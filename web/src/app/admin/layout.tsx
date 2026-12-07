"use client";
import Shell from "@/components/Shell";
import { LoadingScreen, LoadError } from "@/components/Loading";
import { useProfile } from "@/lib/useProfile";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { profile, access, loading, configured, error, retry } = useProfile({ requireAdmin: true });
  if (configured && error) {
    return (
      <div className="main">
        <LoadError message={error} onRetry={retry} />
      </div>
    );
  }
  if (configured && loading) {
    return (
      <div className="main">
        <LoadingScreen />
      </div>
    );
  }
  return (
    <Shell profile={profile} access={access} configured={configured} area="admin">
      {children}
    </Shell>
  );
}
