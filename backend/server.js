// server.js
const express = require('express');
const expressWs = require('express-ws');
const { spawn, exec } = require('child_process');
const { promisify } = require('util');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const os = require('os');

const execPromise = promisify(exec);

const app = express();
expressWs(app);

// Enable CORS for the frontend
app.use(cors());
app.use(express.json());

// Store active containers for cleanup
const activeContainers = new Set();

// Cleanup function to stop all containers on exit
async function cleanup() {
  console.log('\nCleaning up containers...');
  const containerIds = Array.from(activeContainers);
  for (const containerId of containerIds) {
    try {
      await execPromise(`docker stop ${containerId}`).catch(() => { });
      console.log(`Stopped container: ${containerId}`);
    } catch (error) {
      console.error(`Error stopping container ${containerId}:`, error.message);
    }
  }
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

// WebSocket endpoint for terminal connection
app.ws('/terminal', (ws, req) => {
  console.log('New terminal connection established');

  let dockerProcess = null;
  let containerId = null;
  let isClosing = false;
  let resizeTimeout = null;

  // Spawn a new Docker container with Ubuntu
  const startContainer = async () => {
    console.log('Starting new Ubuntu container...');

    try {
      // First, create the container in detached mode to get its ID
      // Use bash with -i flag to keep it interactive and alive
      const createCmd = `docker create --rm -i --init -e TERM=xterm -e PS1='$ ' ubuntu:latest /bin/bash --norc --noprofile -i`;
      console.log('Creating container...');
      const { stdout: createOutput } = await execPromise(createCmd);
      containerId = createOutput.trim();

      if (!containerId) {
        throw new Error('Failed to create container');
      }

      activeContainers.add(containerId);
      console.log(`Container created with ID: ${containerId}`);

      // Start the container
      await execPromise(`docker start ${containerId}`);
      console.log(`Container started: ${containerId}`);

      // Wait a moment for container to be fully ready
      await new Promise(resolve => setTimeout(resolve, 500));

      // Use docker exec instead of attach to create a persistent session
      // exec creates a new bash process that stays alive
      // We use --login to ensure bash runs in interactive mode
      // Use script to create a PTY
      // -q: quiet
      // -c: command
      // /dev/null: output file (we only care about stdout)
      dockerProcess = spawn('docker', [
        'exec',
        '-i',                // Keep STDIN open
        containerId,
        'script',
        '-q',
        '-c',
        '/bin/bash',
        '/dev/null'
      ], {
        stdio: ['pipe', 'pipe', 'pipe']
      });

      console.log('Docker exec process spawned');

      // Send initial input immediately to keep bash alive
      // Bash in non-TTY mode exits immediately if stdin is empty
      setTimeout(() => {
        if (dockerProcess && dockerProcess.stdin && dockerProcess.stdin.writable) {
          try {
            console.log('Sending initial input to bash immediately...');
            // Send a command immediately to keep bash alive
            dockerProcess.stdin.write('echo "Starting terminal..."\n');
          } catch (error) {
            console.error('Error writing initial command:', error);
          }
        }
      }, 100);

      // Send container output to WebSocket client
      dockerProcess.stdout.on('data', (data) => {
        if (ws.readyState === ws.OPEN) {
          ws.send(data.toString());
        }
      });

      dockerProcess.stderr.on('data', (data) => {
        console.error('Docker stderr:', data.toString()); // Add logging
        if (ws.readyState === ws.OPEN) {
          ws.send(data.toString());
        }
      });

      dockerProcess.on('error', (error) => {
        console.error('Docker process error:', error);
        console.error('Error details:', error.message, error.code, error.signal);
        // Clean up container on error
        if (containerId) {
          execPromise(`docker stop ${containerId}`).catch(() => { });
          activeContainers.delete(containerId);
        }
        if (ws.readyState === ws.OPEN) {
          ws.send(`\r\n\x1b[31mError: ${error.message}\x1b[0m\r\n`);
        }
      });

      dockerProcess.on('close', async (code, signal) => {
        console.log(`Docker exec process exited with code: ${code}, signal: ${signal}`);
        console.log(`Container ID was: ${containerId || 'not captured'}`);
        console.log(`Is closing: ${isClosing}`);
        console.log(`WebSocket readyState: ${ws.readyState}`);

        // Don't close WebSocket if it's already closed
        if (ws.readyState !== ws.OPEN) {
          console.log('WebSocket already closed, skipping cleanup');
          if (containerId && !isClosing) {
            activeContainers.delete(containerId);
          }
          return;
        }

        // Check if container is still running
        if (containerId && !isClosing) {
          try {
            const { stdout } = await execPromise(`docker ps --filter id=${containerId} --format "{{.ID}}"`).catch(() => ({ stdout: '' }));
            const isRunning = stdout.trim() === containerId;
            console.log(`Container still running: ${isRunning}`);

            if (!isRunning) {
              console.error('Container has exited!');
            } else if (code !== 0 && code !== null) {
              console.error('Docker exec process exited unexpectedly but container is still running!');
              // Try to reconnect by creating a new exec session
              console.log('Attempting to create new exec session...');
              try {
                dockerProcess = spawn('docker', [
                  'exec',
                  '-i',
                  containerId,
                  '/bin/bash',
                  '--norc',
                  '--noprofile',
                  '-i'
                ], {
                  stdio: ['pipe', 'pipe', 'pipe']
                });

                // Re-attach event handlers
                dockerProcess.stdout.on('data', (data) => {
                  if (ws.readyState === ws.OPEN) {
                    ws.send(data.toString());
                  }
                });

                dockerProcess.stderr.on('data', (data) => {
                  if (ws.readyState === ws.OPEN) {
                    ws.send(data.toString());
                  }
                });

                dockerProcess.on('error', (error) => {
                  console.error('Docker exec error on reconnect:', error);
                });

                dockerProcess.on('close', (code, signal) => {
                  console.log(`Docker exec process exited again: ${code}, signal: ${signal}`);
                });

                console.log('New exec session created');
                return; // Don't close WebSocket
              } catch (error) {
                console.error('Failed to create new exec session:', error);
              }
            }
          } catch (error) {
            console.error('Error checking container status:', error);
          }
        }

        // If container exited unexpectedly and we're not closing, it's an error
        if (code !== 0 && !isClosing && code !== null) {
          console.error('Docker exec process exited unexpectedly!');
          if (ws.readyState === ws.OPEN) {
            ws.send(`\r\n\x1b[31mError: Connection lost (code: ${code}, signal: ${signal})\x1b[0m\r\n`);
          }
        }

        // Clean up container if we're closing
        if (containerId) {
          if (isClosing) {
            // Intentionally closing, stop the container
            try {
              await execPromise(`docker stop ${containerId}`).catch(() => { });
              console.log(`Container stopped: ${containerId}`);
            } catch (error) {
              console.error('Error stopping container:', error);
            }
          }
          activeContainers.delete(containerId);
        }

        if (!isClosing && ws.readyState === ws.OPEN) {
          console.log('Closing WebSocket due to exec process exit');
          ws.close();
        }
      });

      // Send welcome message after WebSocket confirms connection
      setTimeout(() => {
        if (ws.readyState === ws.OPEN && dockerProcess && dockerProcess.stdin && dockerProcess.stdin.writable) {
          try {
            console.log('Sending welcome commands...');
            // Send welcome message
            dockerProcess.stdin.write('echo "Welcome to Ubuntu Docker Terminal!"\n');
            // Send pwd to show current directory
            setTimeout(() => {
              if (ws.readyState === ws.OPEN && dockerProcess && dockerProcess.stdin && dockerProcess.stdin.writable) {
                dockerProcess.stdin.write('pwd\n');
              }
            }, 300);
          } catch (error) {
            console.error('Error writing welcome commands:', error);
          }
        } else {
          console.warn('Cannot write welcome commands - WebSocket or process not ready:', {
            wsOpen: ws.readyState === ws.OPEN,
            hasProcess: !!dockerProcess,
            hasStdin: !!(dockerProcess && dockerProcess.stdin),
            writable: !!(dockerProcess && dockerProcess.stdin && dockerProcess.stdin.writable)
          });
        }
      }, 600);

    } catch (error) {
      console.error('Error starting container:', error);
      if (ws.readyState === ws.OPEN) {
        ws.send(`\r\n\x1b[31mError starting container: ${error.message}\x1b[0m\r\n`);
      }
      ws.close();
    }
  };

  // Handle incoming messages from WebSocket client
  ws.on('message', async (msg) => {
    if (!dockerProcess || !dockerProcess.stdin.writable) {
      return;
    }
    console.log('Received input:', msg.toString());

    try {
      // Check if it's a resize message
      if (typeof msg === 'string' || (Buffer.isBuffer(msg) && msg.toString().startsWith('{'))) {
        try {
          const data = JSON.parse(msg.toString());
          if (data.type === 'resize' && containerId && data.rows && data.cols) {
            // Debounce resize requests
            if (resizeTimeout) {
              clearTimeout(resizeTimeout);
            }

            resizeTimeout = setTimeout(async () => {
              try {
                // Resize the container's TTY using docker exec
                await execPromise(
                  `docker exec -i ${containerId} sh -c "stty rows ${data.rows} cols ${data.cols} 2>/dev/null || true"`
                );
              } catch (err) {
                // stty might not be available, that's okay
                console.log('Resize attempted (may not be supported)');
              }
            }, 100);
            return;
          }
        } catch (e) {
          // Not JSON, treat as regular input
        }
      }

      // Write input to container's stdin
      if (Buffer.isBuffer(msg)) {
        dockerProcess.stdin.write(msg);
      } else {
        dockerProcess.stdin.write(msg.toString());
      }
    } catch (error) {
      console.error('Error writing to container:', error);
      if (ws.readyState === ws.OPEN) {
        ws.send(`\r\n\x1b[31mError: ${error.message}\x1b[0m\r\n`);
      }
    }
  });

  // Handle WebSocket errors
  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
    isClosing = true;
    // Clean up container if it exists
    if (containerId) {
      activeContainers.delete(containerId);
      execPromise(`docker stop ${containerId}`).catch(() => { });
    }
  });

  // Handle WebSocket close
  ws.on('close', async () => {
    console.log('WebSocket connection closed by client');
    console.log(`Closing state before setting: ${isClosing}`);
    isClosing = true;

    if (resizeTimeout) {
      clearTimeout(resizeTimeout);
    }

    if (dockerProcess) {
      try {
        dockerProcess.stdin.end();
        dockerProcess.kill('SIGTERM');
      } catch (error) {
        console.error('Error closing docker process:', error);
      }
    }

    if (containerId) {
      activeContainers.delete(containerId);
      try {
        // Ensure container is stopped
        await execPromise(`docker stop ${containerId}`).catch(() => { });
      } catch (error) {
        console.error('Error stopping container:', error);
      }
    }
  });

  // Start the container
  startContainer().catch((error) => {
    console.error('Failed to start container:', error);
    if (ws.readyState === ws.OPEN) {
      ws.send(`\r\n\x1b[31mFailed to start container: ${error.message}\x1b[0m\r\n`);
      ws.close();
    }
  });
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', activeContainers: activeContainers.size });
});

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
  console.log(`===========================================`);
  console.log(`Terminal backend server running on port ${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}/terminal`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`===========================================`);
  console.log('Waiting for connections...\n');
});
