// A leading --- block, only if its first line looks like `key:` so that a note
// which merely starts with a divider is left alone. Group 1 is the body.
export const frontmatterPattern = /^---[ \t]*\n(?=[\w][\w .-]*:)([\s\S]*?)\n---[ \t]*(?:\n|$)/
