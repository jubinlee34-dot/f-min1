/* 단일 HTML 빌드 — CSS/로컬 JS를 index.html 안에 인라인으로 합친다.
   사용: node build-single.mjs [출력경로]
   기본 출력: /workspace/downloads/금융왕-키우기-라이브-레이스.html            */
import fs from "node:fs";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname);
const out = process.argv[2] || "/workspace/downloads/금융왕-키우기-라이브-레이스.html";

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");

html = html.replace(/<link rel="stylesheet" href="css\/styles\.css(?:\?[^"]*)?">\s*/,
  () => "<style>\n" + fs.readFileSync(path.join(root, "css/styles.css"), "utf8") + "\n</style>\n");

html = html.replace(/<script src="js\/([^"?]+)(?:\?[^"]*)?"><\/script>\s*/g, (m, f) =>
  "<script>\n" + fs.readFileSync(path.join(root, "js", f), "utf8") + "\n</script>\n");

if (/<script src="js\//.test(html) || /href="css\//.test(html)) {
  console.error("인라인 처리되지 않은 로컬 자산이 남아 있습니다.");
  process.exit(1);
}

fs.writeFileSync(out, html);
console.log("빌드 완료:", out, Math.round(html.length / 1024) + "KB");
