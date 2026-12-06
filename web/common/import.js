export async function readFile(input, maxBytes = 8_000_000) {
  const file = input.files[0];
  if (!file) return null;
  if (file.size > maxBytes) throw new Error('文件超过本页面支持的大小');
  return file;
}
export async function readJSON(input) {
  const file = await readFile(input);
  return file ? JSON.parse(await file.text()) : null;
}
