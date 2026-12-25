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

  const firstTime = Boolean(status && !status.configured);

  async function unlock() {
    setBusy(true);
    setNote("");
    try {
      await submitOwnerPassword(password);
      setPassword("");
      setStatus({ configured: true, authenticated: true });
      onUnlocked?.();
    } catch {
      setNote(
        firstTime
          ? t(lang, "ตั้งรหัสผ่านไม่สำเร็จ ใช้รหัสอย่างน้อย 8 ตัวอักษร", "Could not set the owner passcode. Use at least 8 characters.")
          : t(lang, "รหัสผ่านเจ้าของไม่ถูกต้อง", "That owner passcode did not match."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="owner-passcode-card" aria-label={t(lang, "รหัสผ่านเจ้าของ", "Owner passcode")}>
      <p className="nova-kicker">{t(lang, "OWNER PASSCODE", "OWNER PASSCODE")}</p>
      <h3>
        {firstTime
          ? t(lang, "ตั้งรหัสผ่านเจ้าของ (Owner Passcode)", "Set owner passcode")
          : t(lang, "กรอกรหัสผ่านเจ้าของเพื่อควบคุมคอม (KAIZEN)", "Enter the owner passcode to control KAIZEN")}
      </h3>
      <p>
        {firstTime
          ? t(lang, "ใช้รหัสอย่างน้อย 8 ตัวอักษร แล้วปลดล็อก PC Link บนคอมและมือถือ", "Use at least 8 characters, then unlock PC Link on this PC and your phone.")
          : t(lang, "ลงชื่อเข้าใช้ครั้งเดียว แล้วดูสถานะคอม ดาวน์โหลด NOVA-PC-Link.bat และเปิดปิดแอปได้ทันที", "Sign in once to see PC status, download NOVA-PC-Link.bat, and open or close apps.")}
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
          autoComplete={firstTime ? "new-password" : "current-password"}
          minLength={8}
        />
        <button className="primary-export" type="submit" disabled={busy || password.length < 8 || !status}>
          {firstTime ? t(lang, "ตั้งรหัสและปลดล็อก", "Set and unlock") : t(lang, "เข้าสู่ระบบ", "Sign in")}
        </button>
      </form>
      {note ? <p className="apps-status" role="status">{note}</p> : null}
    </section>
  );
}
