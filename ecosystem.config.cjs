module.exports = {
  apps: [
    {
      name: "streamv-api",
      cwd: "./server",
      script: "dist/index.js",
      instances: 1, // Keep 1 instance for in-memory Watch Party rooms & FFmpeg worker queue
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
        PORT: 4000,
      },
      error_file: "../logs/api-error.log",
      out_file: "../logs/api-out.log",
      time: true,
    },
    {
      name: "streamv-web",
      cwd: "./web",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3000 -H 127.0.0.1",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
      },
      error_file: "../logs/web-error.log",
      out_file: "../logs/web-out.log",
      time: true,
    },
  ],
};
