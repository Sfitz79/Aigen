'use client';

import { useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function LoginPageContent() {
  const router = useRouter();
  const search = useSearchParams();

  useEffect(() => {
    const raw = search.get('next');
    const nextPath = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/home';
    router.replace(nextPath);
    router.refresh();
  }, [router, search]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#040b14] text-slate-100 font-sans p-4">
      <div className="text-center">
        <p className="text-sm text-slate-300">Opening the app…</p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginPageContent />
    </Suspense>
  );
}
