module.exports = {
  apps: [
    {
      name: "quorixstream-api",
      cwd: "/srv/websites/quorixstream/current/server",
      script: "dist/index.js",
      instances: 1, // Keep 1 instance for in-memory Watch Party rooms & FFmpeg worker queue
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
        PORT: 4000,
      },
      error_file: "/srv/websites/quorixstream/shared/logs/api-error.log",
      out_file: "/srv/websites/quorixstream/shared/logs/api-out.log",
      time: true,
    },
    {
      name: "quorixstream-web",
      cwd: "/srv/websites/quorixstream/current/web",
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
      error_file: "/srv/websites/quorixstream/shared/logs/web-error.log",
      out_file: "/srv/websites/quorixstream/shared/logs/web-out.log",
      time: true,
    },
  ],
};
