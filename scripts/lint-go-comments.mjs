const token = /`[^`]*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*.*?\*\//gs;
const directive = /^\/\/go:(?:build|embed)\s+\S/;

export function goComments(source) {
  const comments = [];
  for (const { 0: text, index } of source.matchAll(token)) {
    if (text.startsWith('/') && !directive.test(text)) {
      comments.push({ start: index, end: index + text.length });
    }
  }
  return comments;
}
