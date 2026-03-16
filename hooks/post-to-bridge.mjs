import http from "node:http";

export async function postToBridge(endpoint) {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;

  let body;
  try {
    body = JSON.stringify(JSON.parse(input));
  } catch {
    body = JSON.stringify({ raw: input });
  }

  const port = process.env.CC_BRIDGE_PORT || "19199";

  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: parseInt(port),
        path: endpoint,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
        timeout: 5000,
      },
      (res) => {
        res.resume();
        resolve();
      }
    );
    req.on("error", () => resolve());
    req.on("timeout", () => {
      req.destroy();
      resolve();
    });
    req.write(body);
    req.end();
  });
}
