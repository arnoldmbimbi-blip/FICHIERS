export function WorkspaceSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="acm-skeleton h-8 w-56" />
          <div className="acm-skeleton h-4 w-72 max-w-full" />
        </div>
        <div className="flex gap-2">
          <div className="acm-skeleton h-10 w-36" />
          <div className="acm-skeleton h-10 w-28" />
        </div>
      </div>

      <div className="acm-skeleton h-44 w-full !rounded-2xl" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="acm-card p-5 space-y-3">
            <div className="flex justify-between items-center">
              <div className="acm-skeleton h-3.5 w-24" />
              <div className="acm-skeleton h-7 w-7 !rounded-lg" />
            </div>
            <div className="acm-skeleton h-8 w-16" />
            <div className="acm-skeleton h-3 w-28" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 acm-card p-6 space-y-4">
          <div className="acm-skeleton h-6 w-44" />
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="acm-skeleton h-12 w-full" />
            ))}
          </div>
        </div>
        <div className="lg:col-span-7 acm-card p-6 space-y-4">
          <div className="acm-skeleton h-6 w-52" />
          <div className="acm-skeleton h-64 w-full" />
        </div>
      </div>
    </div>
  );
}

export function PageScreenSkeleton() {
  return (
    <div className="min-h-dvh acm-canvas p-4 sm:p-8 flex items-center justify-center" aria-busy="true">
      <div className="w-full max-w-xl acm-card p-6 sm:p-8 space-y-5">
        <div className="flex flex-col items-center gap-3">
          <div className="acm-skeleton h-20 w-20 !rounded-full" />
          <div className="acm-skeleton h-4 w-40" />
          <div className="acm-skeleton h-7 w-64" />
        </div>
        <div className="space-y-3">
          <div className="acm-skeleton h-12 w-full" />
          <div className="acm-skeleton h-12 w-full" />
        </div>
      </div>
    </div>
  );
}
