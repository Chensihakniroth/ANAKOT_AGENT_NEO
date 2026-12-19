/**
 * How many pages a PDF carries, from its own page objects. The preview pane
 * needs this to offer page-by-page navigation over the chrome-less viewer;
 * a `data:` URL is the only handle it keeps.
 */
export function countPdfPages(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')

  if (comma < 0) {
    return 0
  }

  let binary: string

  try {
    binary = atob(dataUrl.slice(comma + 1))
  } catch {
    return 0
  }

  // `/Type /Page` marks a page object; `/Type /Pages` is the tree node above them.
  return binary.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0
}
