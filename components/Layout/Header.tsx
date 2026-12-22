import Image from "next/image";
import Link from "next/link";
import { GitBranch } from "lucide-react";

const Header: React.FC = () => (
  <header className="border-b bg-white">
    <div className="mx-auto flex w-full max-w-[1480px] items-center justify-between gap-4 px-3 py-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Image src="/favicon.ico" alt="" width={28} height={28} />
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-tight">Nest</h1>
          <p className="truncate text-xs text-neutral-500">Find the best spot for your Wi-Fi router</p>
        </div>
      </div>
      <Link
        href="https://github.com/shm-dsgn/router-ranger"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
      >
        <GitBranch className="size-3.5" /> <span className="hidden sm:inline">View on GitHub</span>
      </Link>
    </div>
  </header>
);

export default Header;
