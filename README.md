# Docker Terminal Web Application

A full-stack web application that provides an interactive terminal interface to Ubuntu Docker containers.

## Features

- 🐳 Spawns fresh Ubuntu containers for each session
- 💻 Full interactive bash terminal in the browser
- 🔄 Auto-reconnect on connection loss
- 🧹 Automatic container cleanup
- 🎨 Modern UI with Tailwind CSS
- 🚀 WebSocket-based real-time communication

## Prerequisites

- Docker Desktop (running)
- Node.js (v14+)
- npm or yarn

## Quick Start

### Option 1: Using Docker Compose (Recommended)

```bash
# Build and start all services
docker-compose up --build

# Or run in detached mode
docker-compose up -d --build
```

Then navigate to `http://localhost:3000`

### Option 2: Manual Start

#### 1. Pull Ubuntu Image
```bash
docker pull ubuntu:latest
```

#### 2. Install Dependencies

**Backend:**
```bash
cd backend
npm install
```

**Frontend:**
```bash
cd frontend
npm install
```

#### 3. Start the Application

**Terminal 1 - Backend:**
```bash
cd backend
npm start
```

**Terminal 2 - Frontend:**
```bash
cd frontend
npm start
```

#### 4. Open Browser

Navigate to `http://localhost:3000`

### Option 3: Using the Start Script

```bash
# Make sure script is executable (already done)
chmod +x start.sh

# Run the script
./start.sh
```

## Project Structure

```
docker-terminal-project/
├── backend/
│   ├── server.js          # WebSocket server & Docker integration
│   ├── package.json
│   ├── Dockerfile         # Docker image for backend
│   └── .gitignore
├── frontend/
│   ├── src/
│   │   ├── App.js         # React terminal component
│   │   ├── index.js
│   │   └── index.css      # Tailwind CSS
│   ├── public/
│   │   └── index.html
│   ├── package.json
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── Dockerfile         # Docker image for frontend
│   ├── nginx.conf         # Nginx configuration
│   └── .gitignore
├── docker-compose.yml     # Docker Compose configuration
├── start.sh               # Quick start script
└── README.md
```

## Usage

Once connected, you can run any Ubuntu/bash command:

```bash
whoami
pwd
ls -la
cat /etc/os-release
apt update
apt install -y curl vim git
python3 --version
```

## Keyboard Shortcuts

- `Ctrl+C` - Interrupt current process
- `Ctrl+D` - Exit shell (closes container)
- Arrow keys - Navigate command history and cursor
- `Tab` - Auto-complete (when supported)
- Copy/Paste - Standard browser shortcuts

## Configuration

### Change Backend Port

Edit `backend/server.js` or set environment variable:
```bash
PORT=3002 npm start
```

Don't forget to update the WebSocket URL in `frontend/src/App.js`:
```javascript
const ws = new WebSocket('ws://localhost:3002/terminal');
```

## Security Warning

⚠️ **This application is for development/testing only!**

- No authentication or authorization
- Containers have access to host resources
- Do not expose to public internet without proper security measures

## Troubleshooting

### "Cannot connect to Docker daemon"
- Ensure Docker Desktop is running
- Check: `docker ps`

### "Port already in use"
- Change the PORT in server.js
- Or kill the process using the port

### Terminal not displaying output
- Check browser console for WebSocket errors
- Verify backend is running
- Check Docker is accessible

### Permission errors in container
- Container runs as root by default
- Some operations may still require additional privileges

## Recent Improvements

✨ **Latest Updates:**
- ✅ Improved container ID detection using `--cidfile` for reliability
- ✅ Enhanced error handling and recovery mechanisms
- ✅ Added terminal resize support (automatic on window resize)
- ✅ Better Docker container cleanup on disconnect
- ✅ Added Docker Compose support for easier deployment
- ✅ Improved TTY handling for better terminal compatibility

## Cleanup

### Stop all terminal containers:
```bash
docker stop $(docker ps -q --filter "ancestor=ubuntu:latest")
docker rm $(docker ps -aq --filter "ancestor=ubuntu:latest")
```

### If using Docker Compose:
```bash
docker-compose down
```

### Stop all containers (be careful - stops ALL containers):
```bash
docker stop $(docker ps -q)
docker rm $(docker ps -aq)
```

## License

MIT

## Contributing

Pull requests are welcome! For major changes, please open an issue first.
