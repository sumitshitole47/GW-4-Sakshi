"use client";

import React, { useRef } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";
import { ArrowUpRight } from "lucide-react";

export type MagneticButtonVariant = "dark" | "white" | "lime" | "ghost";
export type MagneticButtonSize = "sm" | "md" | "lg";

export interface MagneticButtonProps {
  children: React.ReactNode;
  variant?: MagneticButtonVariant;
  size?: MagneticButtonSize;
  icon?: React.ReactNode;
  hideIcon?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  title?: string;
}

const SIZE_CLASSES: Record<MagneticButtonSize, string> = {
  sm: "px-3.5 py-2 text-xs gap-1.5",
  md: "px-5 py-2.5 text-sm gap-2",
  lg: "px-6 py-3.5 text-sm font-bold gap-2.5",
};

const VARIANT_STYLES: Record<
  MagneticButtonVariant,
  {
    base: string;
    sweep: string;
    hoverText: string;
    iconBg: string;
    iconHoverText: string;
  }
> = {
  dark: {
    base: "bg-[#0B2E22] text-white border border-[#0B2E22] shadow-[0_10px_28px_-12px_rgba(11,46,34,0.45)]",
    sweep: "bg-[#E1FF04]",
    hoverText: "group-hover:text-[#0B2E22]",
    iconBg: "bg-white/12 text-[#E1FF04] group-hover:bg-[#0B2E22] group-hover:text-[#E1FF04]",
    iconHoverText: "",
  },
  white: {
    base: "bg-white text-[#0B2E22] border border-[rgba(11,46,34,0.12)] shadow-[0_8px_24px_-12px_rgba(11,46,34,0.18)]",
    sweep: "bg-[#0B2E22]",
    hoverText: "group-hover:text-white",
    iconBg: "bg-[#0B2E22]/6 text-[#0B2E22] group-hover:bg-[#E1FF04] group-hover:text-[#0B2E22]",
    iconHoverText: "",
  },
  lime: {
    base: "bg-[#E1FF04] text-[#0B2E22] border border-[#0B2E22]/10 shadow-[0_12px_30px_-10px_rgba(225,255,4,0.65)]",
    sweep: "bg-[#0B2E22]",
    hoverText: "group-hover:text-[#E1FF04]",
    iconBg: "bg-[#0B2E22] text-[#E1FF04] group-hover:bg-[#E1FF04] group-hover:text-[#0B2E22]",
    iconHoverText: "",
  },
  ghost: {
    base: "bg-transparent text-[#0B2E22] border border-[rgba(11,46,34,0.14)]",
    sweep: "bg-[#0B2E22]",
    hoverText: "group-hover:text-white",
    iconBg: "bg-[#0B2E22]/8 text-[#0B2E22] group-hover:bg-[#E1FF04] group-hover:text-[#0B2E22]",
    iconHoverText: "",
  },
};

export function MagneticButton({
  children,
  variant = "dark",
  size = "md",
  icon,
  hideIcon = false,
  onClick,
  type = "button",
  disabled = false,
  className = "",
  ariaLabel,
  title,
}: MagneticButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 360, damping: 22, mass: 0.4 });
  const springY = useSpring(rawY, { stiffness: 360, damping: 22, mass: 0.4 });

  const style = VARIANT_STYLES[variant];

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    rawX.set(Math.max(-1, Math.min(1, relX)) * 6);
    rawY.set(Math.max(-1, Math.min(1, relY)) * 6);
  };

  const handlePointerLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <motion.button
      ref={buttonRef}
      type={type}
      disabled={disabled}
      onClick={onClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      aria-label={ariaLabel}
      title={title}
      style={{ x: springX, y: springY }}
      whileTap={{ scale: disabled ? 1 : 0.97 }}
      className={`group relative inline-flex cursor-pointer items-center justify-center overflow-hidden rounded-full font-semibold whitespace-nowrap transition-shadow duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B2E22] disabled:cursor-not-allowed disabled:opacity-55 ${SIZE_CLASSES[size]} ${style.base} ${className}`}
    >
      {/* Liquid fill sweep layer */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 translate-y-[102%] rounded-full transition-transform duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-y-0 ${style.sweep}`}
      />

      <span
        className={`relative z-10 inline-flex items-center gap-2 transition-colors duration-300 ${style.hoverText}`}
      >
        <span className="inline-flex items-center gap-1.5">{children}</span>
        {!hideIcon && (
          <span
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${style.iconBg} ${style.iconHoverText}`}
          >
            {icon ?? <ArrowUpRight className="h-3.5 w-3.5" />}
          </span>
        )}
      </span>
    </motion.button>
  );
}
