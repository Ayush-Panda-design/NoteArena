import { DashboardClient } from "@/components/DashboardClient";
import { requireServerAuth } from "@/lib/auth";

export default async function DashboardPage() {
  const user = await requireServerAuth();
  return <DashboardClient userName={user.name} userEmail={user.email} />;
}
