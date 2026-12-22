import React from "react";

export function LoginFeedback({ id, message, status }) {
  return (
    <div id={id} className="staff-feedback">
      {message ? (
        <div role="alert">{message}</div>
      ) : status ? (
        <div role="status">{status}</div>
      ) : null}
    </div>
  );
}
