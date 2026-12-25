"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/catalog";
import { fetchOwnerStatus, OWNER_AUTH_EVENT, submitOwnerPassword, type OwnerStatus } from "@/lib/ownerAuthClient";
import type { Lang } from "@/lib/types";

export default function OwnerPasscodeCard({
  lang,
  onUnlocked,
}: {
  lang: Lang;
  onUnlocked?: () => void;
}) {
  const [status, setStatus] = useState<OwnerStatus | null>(null);
  const [password, setPassword] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const next = await fetchOwnerStatus();
        if (!alive) return;
        setStatus(next);
      } catch {
        if (alive) setStatus({ configured: false, authenticated: false });
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    const onAuth = () => void refresh();
    window.addEventListener(OWNER_AUTH_EVENT, onAuth);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(OWNER_AUTH_EVENT, onAuth);
    };
  }, []);

  if (status?.authenticated) return null;

  const configured = Boolean(status?.configured);

  async function unlock() {
    setBusy(true);
    setNote("");
    try {
      await submitOwnerPassword(password);
      setPassword("");
      setStatus({ configured: true, authenticated: true });
      onUnlocked?.();
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setNote(
        code === "owner_passcode_not_configured"
          ? t(lang, "เจ้าของตั้งค่า OWNER_PASSCODE ใน Grok Build Secrets ก่อน จึงจะปลดล็อกได้", "The owner must set OWNER_PASSCODE in Grok Build Secrets before unlock.")
          : t(lang, "รหัสผ่านเจ้าของไม่ถูกต้อง", "That owner passcode did not match."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="owner-passcode-card" aria-label={t(lang, "รหัสผ่านเจ้าของ", "Owner passcode")}>
      <p className="nova-kicker">{t(lang, "OWNER PASSCODE", "OWNER PASSCODE")}</p>
      <h3>{t(lang, "กรอกรหัสผ่านเจ้าของ (Owner Passcode) เพื่อปลดล็อก", "Enter the owner passcode to unlock")}</h3>
      {configured ? (
        <>
          <p>
            {t(lang, "ลงชื่อเข้าใช้ครั้งเดียว แล้วดูสถานะคอม ดาวน์โหลด NOVA-PC-Link.bat และเปิดปิดแอปได้ทันที", "Sign in once to see PC status, download NOVA-PC-Link.bat, and open or close apps.")}
          </p>
          <form
            className="owner-passcode-form"
            onSubmit={(event) => {
              event.preventDefault();
              void unlock();
            }}
          >
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={t(lang, "รหัสผ่านเจ้าของ", "Owner passcode")}
              autoComplete="current-password"
              minLength={8}
            />
            <button className="primary-export" type="submit" disabled={busy || password.length < 8 || !status}>
              {t(lang, "เข้าสู่ระบบ", "Sign in")}
            </button>
          </form>
        </>
      ) : (
        <p>
          {status
            ? t(lang, "เจ้าของตั้งค่า OWNER_PASSCODE ใน Grok Build Secrets ก่อน จึงจะปลดล็อกได้", "The owner must set OWNER_PASSCODE in Grok Build Secrets before unlock.")
            : t(lang, "กำลังตรวจรหัสผ่านเจ้าของ", "Checking the owner passcode")}
        </p>
      )}
      {note ? <p className="apps-status" role="status">{note}</p> : null}
    </section>
  );
}
