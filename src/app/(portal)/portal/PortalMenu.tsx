"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { useRef } from "react";

import { Icon, type IconName } from "@/components/ui/Icon";

type Item = { href: string; label: string; icon: IconName; current: boolean };

/**
 * The phone's "More" sheet: the destinations that do not fit on the bottom bar,
 * plus contact and sign-out. A native modal `<dialog>`, so focus is trapped,
 * Escape closes it and the page behind is inert without any script of ours.
 */
export function PortalMenu({
  items,
  active,
  userName,
  phone,
  phoneDisplay,
  whatsappHref,
}: {
  items: Item[];
  active: boolean;
  userName: string;
  phone: string;
  phoneDisplay: string;
  whatsappHref: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-haspopup="dialog"
        aria-current={active ? "page" : undefined}
        className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-xs font-bold transition-colors active:bg-white/10 ${active ? "text-white" : "text-navy-200"}`}
      >
        <Icon name="more" className="h-6 w-6" />
        More
      </button>
      <dialog
        ref={dialog}
        aria-label="More"
        onClick={(event) => {
          // A click on the backdrop (the dialog element itself) closes it.
          if (event.target === dialog.current) close();
        }}
        className="m-0 mb-0 mt-auto w-full max-w-none rounded-t-3xl bg-white p-0 text-navy-900 backdrop:bg-navy-900/60"
      >
        <div className="px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-navy-700">Signed in as {userName}</p>
            <button type="button" onClick={close} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-navy-900 hover:bg-navy-100" aria-label="Close menu">
              <Icon name="close" />
            </button>
          </div>
          <ul className="mt-2 divide-y divide-navy-100">
            {items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={close}
                  aria-current={item.current ? "page" : undefined}
                  className={`flex min-h-14 items-center gap-3 text-base font-bold ${item.current ? "text-flame-700" : "text-navy-900"}`}
                >
                  <Icon name={item.icon} className="h-6 w-6 text-navy-600" />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-navy-900 px-3 text-sm font-extrabold text-white active:bg-navy-700">
              <Icon name="phone" className="h-5 w-5" />
              Call
            </a>
            <a href={whatsappHref} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-edge px-3 text-sm font-extrabold text-navy-900 active:bg-navy-50">
              <Icon name="chat" className="h-5 w-5" />
              WhatsApp
            </a>
          </div>
          <p className="mt-2 text-center text-xs text-navy-700">{phoneDisplay}</p>
          <button
            type="button"
            onClick={() => void signOut({ callbackUrl: "/portal/login" })}
            className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-edge text-sm font-extrabold text-navy-900 active:bg-navy-50"
          >
            <Icon name="logout" className="h-5 w-5" />
            Sign out
          </button>
        </div>
      </dialog>
    </>
  );
}
