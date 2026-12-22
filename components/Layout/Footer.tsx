import Link from "next/link";

const Footer: React.FC = () => (
  <footer className="mt-8 border-t bg-white">
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-1 px-3 py-4 text-xs text-neutral-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <p>
        Built with 🧡 by{" "}
        <Link href="https://sohamdutta.in" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
          Soham Dutta
        </Link>
        . Your floor plan never leaves your browser.
      </p>
      <p>&copy; {new Date().getFullYear()} Nest</p>
    </div>
  </footer>
);

export default Footer;
