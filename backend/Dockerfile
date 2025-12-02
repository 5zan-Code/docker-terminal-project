FROM node:18-alpine

WORKDIR /app

# Install Docker CLI (required for spawning containers)
RUN apk add --no-cache docker-cli coreutils util-linux

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy application files
COPY . .

# Expose port
EXPOSE 3001

# Start the server
CMD ["node", "server.js"]

