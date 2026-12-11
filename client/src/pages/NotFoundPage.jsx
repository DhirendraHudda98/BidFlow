import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 text-center">
      <p className="text-6xl font-extrabold text-indigo-600 mb-2">404</p>
      <h1 className="text-2xl font-bold mb-2">Page not found</h1>
      <p className="text-slate-500 dark:text-slate-400 mb-6">
        The page or auction you are looking for does not exist.
      </p>
      <Link
        to="/"
        className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
      >
        Back to Auctions
      </Link>
    </div>
  );
}
