type Child = Node | string | false | undefined | null

/** an element with its properties and children */
export function h<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Partial<Omit<HTMLElementTagNameMap[Tag], "style">> & { role?: string } = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[Tag] {
  const element = Object.assign(document.createElement(tag), properties)
  element.append(...children.flat().filter((child) => child !== false && child != null))
  return element
}

export const button = (
  text: string,
  onclick: (event: MouseEvent) => void,
  className = "",
): HTMLButtonElement => h("button", { type: "button", className, onclick }, text)

/** published HTML, whose links leave the app */
export function published(html: string, lang: string): HTMLElement {
  const text = h("div", { className: "text", lang, innerHTML: html })
  for (const link of text.querySelectorAll("a"))
    Object.assign(link, { target: "_blank", rel: "noopener noreferrer" })
  return text
}

export const many = (count: number, one: string, more = `${one}s`): string =>
  `${count.toLocaleString("en")} ${count === 1 ? one : more}`

/** "a", "a and b", "a, b and c" */
export const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
