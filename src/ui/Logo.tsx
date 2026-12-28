import Image from "next/image";
import Link from "next/link";

export function Logo({ year }: { year?: number }) {
  return (
    <Link className="logo" href="/">
      vibewrapped{year && <span className="edition"> {year}</span>}
    </Link>
  );
}

export const repository = "https://github.com/vishytheswishy/vibewrapped";

export function Credit({ source = true }: { source?: boolean }) {
  return (
    <span className="credits">
      {source && (
        <a
          className="credit source"
          href={repository}
          target="_blank"
          rel="noreferrer"
          aria-label="Open source on GitHub"
        >
          <Image width={24} height={24} src="/art/github.svg" alt="" />
          <span>vishytheswishy/vibewrapped</span>
        </a>
      )}
      <a className="credit" href="https://vishaal.design" target="_blank" rel="noreferrer">
        <Image width={24} height={24} src="/art/vishaal.svg" alt="" />
        <span>vishaal.design</span>
      </a>
    </span>
  );
}
