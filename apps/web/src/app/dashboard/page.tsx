import { LogoutButton } from "@/components/LogoutButton";
import { requireServerAuth } from "@/lib/auth";

export default async function DashboardPage() {
  const user = await requireServerAuth();

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <header className="flex items-center justify-between border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Host Dashboard</h1>
          <p className="mt-1 text-sm text-slate-400">
            Signed in as {user.name} ({user.email})
          </p>
        </div>
        <LogoutButton />
      </header>

      <section className="mt-8 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-lg font-semibold text-white">
          Study Materials & Quiz Sets
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          Your authenticated host session is active. Upload documents and launch
          live quiz rooms here.
        </p>
      </section>
    </main>
  );
}
