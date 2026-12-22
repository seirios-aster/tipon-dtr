import React, { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowRight, Mail, RotateCw } from "lucide-react";
import { LoginFeedback } from "./LoginFeedback.jsx";
import { db } from "./connection.mjs";

const address = z.object({
  email: z.string().trim().email("Enter your work email.").toLowerCase(),
});
const verification = z.object({
  token: z
    .string()
    .trim()
    .regex(/^\d{6,10}$/, "Enter the numeric code from your email."),
});

export function EmailCode({ onLogin, usePassword, notice, clearNotice }) {
  const [email, setEmail] = useState("");
  const [error, fail] = useState("");
  const [status, inform] = useState("");
  const [retryAt, delay] = useState(0);
  const [resending, resend] = useState(false);
  const [now, tick] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const {
    register,
    handleSubmit,
    resetField,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(email ? verification : address) });

  const busy = resending || isSubmitting;
  useEffect(() => {
    if (!retryAt) return;
    const id = setInterval(() => {
      const t = Date.now();
      tick(t);
      if (t >= retryAt) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [retryAt]);
  useEffect(() => {
    if (email) setFocus("token");
  }, [email, setFocus]);

  async function send(target) {
    clearNotice();
    fail("");
    inform("");
    try {
      const { error } = await db.auth.signInWithOtp({
        email: target,
        options: { shouldCreateUser: false },
      });
      if (
        error &&
        error.status !== 429 &&
        error.code !== "otp_disabled" &&
        error.code !== "signup_disabled"
      )
        throw error;
      const start = Date.now();
      tick(start);
      delay(start + 60000);
      setEmail(target);
      if (error?.status === 429) {
        fail(
          "Too many requests. Enter the latest code you received or wait before requesting another.",
        );
        return;
      }
      if (email) {
        resetField("token");
        inform("Check your inbox for the latest code.");
        setFocus("token");
      }
    } catch {
      fail("Couldn’t request a code. Try again later or use a password.");
    }
  }
  async function verify({ token }) {
    clearNotice();
    fail("");
    inform("");
    try {
      const { data, error } = await db.auth.verifyOtp({
        type: "email",
        email,
        token,
      });
      if (error || !data.session || !data.user) {
        fail(
          error?.status === 429
            ? "Too many attempts. Wait before trying again."
            : "That code is invalid or expired. Enter the latest code or request another.",
        );
        return;
      }
      resetField("token");
      await onLogin(data.user);
    } catch {
      await db.auth.signOut({ scope: "local" }).catch(() => {});
      fail("Couldn’t finish signing in. Check your connection and try again.");
    }
  }

  return (
    <form
      onSubmit={handleSubmit(
        email
          ? (values) => !busy && verify(values)
          : ({ email }) => !busy && !remaining && send(email),
      )}
      noValidate
    >
      <img alt="Tipon" src={import.meta.env.BASE_URL + "logo.webp"} />
      <h2>{email ? "Check your email" : "Staff sign in"}</h2>
      {email ? (
        <>
          <p className="otp-hint">
            If <strong>{email}</strong> has an account, check its inbox for a
            one-time code.
          </p>
          <label>
            Sign-in code
            <input
              key="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              readOnly={busy}
              aria-invalid={!!errors.token}
              aria-describedby="staff-token-feedback"
              {...register("token")}
            />
          </label>
        </>
      ) : (
        <>
          <p>Enter your work email to get a one-time code.</p>
          <label>
            Work email
            <input
              key="address"
              type="email"
              autoComplete="username"
              readOnly={busy}
              aria-invalid={!!errors.email}
              aria-describedby="staff-email-feedback"
              {...register("email")}
            />
          </label>
        </>
      )}
      <LoginFeedback
        id={email ? "staff-token-feedback" : "staff-email-feedback"}
        message={
          (email ? errors.token : errors.email)?.message || error || notice
        }
        status={status}
      />
      <button
        type="submit"
        className="primary w-full"
        disabled={busy || (!email && remaining > 0)}
      >
        {email ? (
          <>
            {isSubmitting ? "Checking…" : "Verify code"}
            <ArrowRight />
          </>
        ) : (
          <>
            <Mail />
            {remaining
              ? "Try again in " + remaining + "s"
              : isSubmitting
                ? "Sending…"
                : "Send code"}
          </>
        )}
      </button>
      {email && (
        <div className="otp-actions">
          <button
            type="button"
            className="plain link"
            disabled={busy}
            onClick={() => {
              resetField("token");
              clearNotice();
              setEmail("");
              fail("");
              inform("");
              delay(0);
            }}
          >
            Change email
          </button>
          <button
            type="button"
            className="plain link"
            disabled={busy || remaining > 0}
            onClick={async () => {
              resend(true);
              try {
                await send(email);
              } finally {
                resend(false);
              }
            }}
          >
            <RotateCw />
            {remaining ? "Resend in " + remaining + "s" : "Resend code"}
          </button>
        </div>
      )}
      <button
        type="button"
        className="plain link w-full mt-3"
        disabled={busy}
        onClick={usePassword}
      >
        Use a password instead
      </button>
    </form>
  );
}
