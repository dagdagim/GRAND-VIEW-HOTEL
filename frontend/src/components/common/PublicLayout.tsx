import React, { Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { LoadingRows } from './PageStates';

/** Menu and footer around every page of the public website. */
export const PublicLayout: React.FC = () => {
  const { pathname } = useLocation();
  return (
    <div className="site flex min-h-screen flex-col">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[3px] focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to content
      </a>
      <Navbar />
      <div id="content" className="flex-1">
        <Suspense
          fallback={
            <div className="mx-auto min-h-[60vh] max-w-7xl px-4 py-12">
              <LoadingRows />
            </div>
          }
        >
          <div key={pathname} className="page-in">
            <Outlet />
          </div>
        </Suspense>
      </div>
      <Footer />
    </div>
  );
};
