'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Brand } from './brand';
import { PropertyNavigation } from './property-navigation';
import { SupportNavigation } from './support-navigation';
import { AccountDropdown } from './account-dropdown';
import { type Role } from '@/lib/roles';

export function SiteHeader({ role, name }: { role: Role | null; name?: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const close = () => setOpen(false);
  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand light={false} href="/" compactOnMobile />
        <button
          type="button"
          className="menu-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="site-navigation"
          aria-label={open ? 'Đóng menu' : 'Mở menu'}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
        <nav id="site-navigation" aria-label="Điều hướng chính" className={open ? 'nav-open' : ''}>
          <Link href="/" aria-current={pathname === '/' ? 'page' : undefined} onClick={close}>
            Trang chủ
          </Link>
          <PropertyNavigation />
          <SupportNavigation onNavigate={close} />
          <Link href="/#ve-terava" onClick={close}>
            Về TERAVA
          </Link>
          <div className="header-drawer-account">
            {role ? (
              <AccountDropdown role={role} name={name} />
            ) : (
              <>
                <Link href="/sign-in" onClick={close}>
                  Đăng nhập
                </Link>
                <Link href="/sign-up" className="button primary" onClick={close}>
                  Đăng ký <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </>
            )}
          </div>
        </nav>
        <div className="header-account">
          {role ? (
            <AccountDropdown role={role} name={name} />
          ) : (
            <>
              <Link href="/sign-in" className="header-signin-link">
                Đăng nhập
              </Link>
              <Link href="/sign-up" className="button primary">
                Đăng ký <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
