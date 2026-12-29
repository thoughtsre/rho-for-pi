/** `showHidden`, on one line. */
export function oneLine(text: string): string {
  return showHidden(text).replaceAll("\n", "<U+000A>").replaceAll("\t", " ");
}

/**
 * Show control and invisible characters as codes, so that they can't hide or
 * reorder text, or control the terminal. Keeps line breaks and tabs.
 */
export function showHidden(text: string): string {
  return text.replace(
    /[^\P{C}\n\t\p{Cn}]|[\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
    (character) => {
      const code = character.codePointAt(0) ?? 0;
      return `<U+${code.toString(16).toUpperCase().padStart(4, "0")}>`;
    },
  );
}
