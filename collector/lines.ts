/**
 * Yields each line that contains one of `markers`, without holding the file in
 * memory. Logs run to gigabytes and most lines are tool output we ignore.
 */
export async function* linesWith(
  chunks: AsyncIterable<Uint8Array>,
  markers: string[],
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  const wanted = (line: string) => markers.some((marker) => line.includes(marker));
  let rest = "";
  for await (const chunk of chunks) {
    const text = decoder.decode(chunk, { stream: true });
    let from = 0;
    for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", from)) {
      const line = rest + text.slice(from, at);
      rest = "";
      if (wanted(line)) yield line;
      from = at + 1;
    }
    rest += text.slice(from);
  }
  rest += decoder.decode();
  if (wanted(rest)) yield rest;
}
