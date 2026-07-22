// 🚦 Dispatcher: بسته‌ به آرگومان اول، یا سرور وب را بالا می‌آورد یا CLI را.
//
//   node src/index.js serve [PORT]   → سرور وب
//   node src/index.js INPUT OUTPUT   → تبدیل CLI (همان cli.js)

import process from "node:process";

const command = process.argv[2];

if (command === "serve") {
  const { startServer } = await import("./server.js");
  const port =
    Number(process.argv[3]) || Number(process.env.PORT) || 3000;
  await startServer(port);
} else {
  await import("./cli.js");
}
