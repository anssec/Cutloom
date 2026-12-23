import Link from 'next/link';
import { requireOwnerPage } from '@/lib/auth';
import { LogoutButton } from '@/components/LogoutButton';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOwnerPage();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-black/10 dark:border-white/10">
        <nav className="mx-auto flex w-full max-w-5xl items-center gap-4 px-4 py-3 text-sm">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="inline-block h-4 w-4 rounded-full bg-gradient-to-br from-indigo-500 via-sky-400 to-emerald-400" />
            Cutloom
          </Link>
          <Link href="/" className="opacity-80 hover:opacity-100">
            Dashboard
          </Link>
          <Link href="/jobs/new" className="opacity-80 hover:opacity-100">
            New video
          </Link>
          <Link href="/ops" className="opacity-80 hover:opacity-100">
            Ops
          </Link>
          <span className="ml-auto">
            <LogoutButton />
          </span>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
