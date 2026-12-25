import { createServer } from "vite";

// bun run dev                                  with the mock server
// GATEWAY=http://127.0.0.1:8318 bun run dev    with a real gateway, a test one
if (!process.env.GATEWAY) {
  const { start } = await import("../mock/server");
  const mock = start(Number(process.env.MOCK_PORT) || 0);
  process.env.GATEWAY = `http://127.0.0.1:${mock.port}`;
  console.log('mock gateway: password "example-password", admin key "example-admin-key"');
}
const server = await createServer({ configFile: "vite.config.ts" });
await server.listen();
server.printUrls();
