const fs = require("node:fs");
const path = require("node:path");

function findArtPath(customPath) {
  if (customPath) return customPath;
  const candidates = [
    path.join(__dirname, "..", "art.txt"),
    path.join(process.cwd(), "art.txt"),
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}

function createArtHandler(customPath) {
  return (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method Not Allowed");
      return;
    }

    const artPath = findArtPath(customPath);
    fs.readFile(artPath, "utf8", (err, data) => {
      if (err) {
        res.writeHead(404, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ error: "art.txt not found" }));
        return;
      }

      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      if (req.method === "HEAD") {
        res.end();
      } else {
        res.end(JSON.stringify({ art: data, filename: path.basename(artPath) }));
      }
    });
  };
}

const defaultHandler = createArtHandler();
defaultHandler.createArtHandler = createArtHandler;

module.exports = defaultHandler;
