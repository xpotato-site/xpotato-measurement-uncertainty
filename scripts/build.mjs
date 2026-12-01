import { copyFile, lstat, mkdir, readFile, readdir } from 'node:fs/promises';

const files = ['index.html', 'style.css', 'model.mjs', 'app.mjs'];
const src = new URL('../src/', import.meta.url);
const distPath = new URL('../dist', import.meta.url);
const dist = new URL('../dist/', import.meta.url);

async function main(args) {
  const check = args.length === 1 && args[0] === '--check';
  if (args.length && !check) throw new Error('使い方: node scripts/build.mjs [--check]');
  if (!check) await mkdir(distPath, { recursive: true });
  if (!(await lstat(distPath)).isDirectory()) throw new Error('dist には専用コピー内の通常のディレクトリを使ってください。');
  for (const entry of await readdir(dist, { withFileTypes: true })) {
    if (!files.includes(entry.name) || !entry.isFile()) throw new Error(`dist に想定外の項目があります: ${entry.name}`);
    if (!check && (await lstat(new URL(entry.name, dist))).nlink > 1) throw new Error(`複数のリンクを持つ出力先です: ${entry.name}`);
  }
  for (const name of files) {
    const source = new URL(name, src);
    const target = new URL(name, dist);
    if (check) {
      const [original, copy] = await Promise.all([readFile(source), readFile(target)]);
      if (!original.equals(copy)) throw new Error(`バイト差があります: ${name}`);
    } else {
      await copyFile(source, target);
    }
  }
  console.log(check ? '4ファイルのバイト一致を確認しました。' : 'dist に4ファイルをコピーしました。');
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
