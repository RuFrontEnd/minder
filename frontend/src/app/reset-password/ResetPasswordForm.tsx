"use client";

import { type FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import axios from "axios";
import { resetPassword } from "@/apis/auth";
import styles from "./page.module.css";

type Message = {
  isError: boolean;
  text: string;
};

export default function ResetPasswordForm({ token }: { token: string }) {
  const [resetToken] = useState(token);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState<Message>({ isError: false, text: "" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isComplete, setIsComplete] = useState(false);

  useEffect(() => {
    if (token) {
      window.history.replaceState(null, "", "/reset-password");
    }
  }, [token]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!resetToken) {
      setMessage({
        isError: true,
        text: "This password reset link is invalid or expired. Request a new one.",
      });
      return;
    }
    if (password.length < 6) {
      setMessage({
        isError: true,
        text: "Password must be at least 6 characters.",
      });
      return;
    }
    if (password !== confirmPassword) {
      setMessage({ isError: true, text: "Passwords do not match." });
      return;
    }

    setIsSubmitting(true);
    setMessage({ isError: false, text: "" });
    try {
      await resetPassword(resetToken, password);
      setIsComplete(true);
      setMessage({
        isError: false,
        text: "Your password has been reset. You can now sign in with your new password.",
      });
    } catch (error: unknown) {
      const responseMessage = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      setMessage({
        isError: true,
        text:
          responseMessage ??
          "Unable to reset your password. Please try again or request a new link.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <h1 className={styles.title}>Reset your password</h1>
        {!isComplete && resetToken && (
          <form className={styles.form} onSubmit={onSubmit}>
            <label className={styles.label} htmlFor="new-password">
              New password
            </label>
            <input
              id="new-password"
              className={styles.input}
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <label className={styles.label} htmlFor="confirm-password">
              Confirm new password
            </label>
            <input
              id="confirm-password"
              className={styles.input}
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            <button
              className={styles.submitButton}
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Updating..." : "Update password"}
            </button>
          </form>
        )}
        {message.text && (
          <p
            className={message.isError ? styles.error : styles.message}
            role="status"
          >
            {message.text}
          </p>
        )}
        {!resetToken && (
          <p className={styles.error}>
            This password reset link is invalid or expired. Request a new one.
          </p>
        )}
        {isComplete && (
          <Link className={styles.link} href="/">
            Return to Minder
          </Link>
        )}
      </section>
    </main>
  );
}
