export function Logo() {
  return (
    <a className="logo" href="/">
      vibewrapped
    </a>
  );
}

export const repository = "https://github.com/vishytheswishy/vibewrapped";

export function Credit({ source = true }: { source?: boolean }) {
  return (
    <span className="credits">
      {source && (
        <a className="credit" href={repository} target="_blank" rel="noreferrer">
          Open source
        </a>
      )}
      <a className="credit" href="https://vishaal.design" target="_blank" rel="noreferrer">
        vishaal.design
      </a>
    </span>
  );
}
