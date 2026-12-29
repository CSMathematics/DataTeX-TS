import React from "react";
import classes from "./StatusBar.module.css";

export const StatusItem = React.forwardRef<
  HTMLSpanElement,
  React.HTMLAttributes<HTMLSpanElement>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={`${classes.item} ${className ?? ""}`.trim()}
    {...props}
  />
));
StatusItem.displayName = "StatusItem";

export const StatusButton = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ className, type = "button", ...props }, ref) => (
  <button
    ref={ref}
    type={type}
    className={`${classes.button} ${className ?? ""}`.trim()}
    {...props}
  />
));
StatusButton.displayName = "StatusButton";
