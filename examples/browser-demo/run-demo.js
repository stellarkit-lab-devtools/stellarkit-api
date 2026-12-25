"use strict";
// Starts proxy.js and the Vite dev server together; Ctrl+C stops both.
const { spawn } = require("child_process");
const path = require("path");

const viteBin = path.join(__dirname, "node_modules", "vite", "bin", "vite.js");
const children = [
  spawn(process.execPath, [path.join(__dirname, "proxy.js")], { stdio: "inherit", env: process.env }),
  spawn(process.execPath, [viteBin], { stdio: "inherit", cwd: __dirname, env: process.env }),
];

const stop = (code = 0) => {
  for (const child of children) if (!child.killed) child.kill();
  process.exit(code);
};
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
