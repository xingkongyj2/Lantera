import { FolderPlus, Import, MessageSquarePlus, Users } from "lucide-react";
import { cn } from "@/lib/cn";

interface IconProps {
  size?: number;
  className?: string;
}

export function CreateConversationIcon({ size = 18, className }: IconProps) {
  return <MessageSquarePlus size={size} className={className} aria-hidden="true" />;
}

export function CreateBotIcon({ size = 18, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      data-create-bot-icon=""
      className={cn("shrink-0", className)}
    >
      <path
        d="M10.5 7.75C14.7 7.75 17.75 10.7 17.75 14.5C17.75 18.35 15.1 20.5 10.5 20.5C5.9 20.5 3.25 18.35 3.25 14.5C3.25 10.7 6.3 7.75 10.5 7.75Z"
        fill="currentColor"
        fillOpacity="0.1"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.5 7.6C10.5 5.95 11.35 4.75 12.85 4.2"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="8.25" cy="14.2" r="1.05" fill="currentColor" />
      <circle cx="12.75" cy="14.2" r="1.05" fill="currentColor" />
      <path
        d="M18.75 3.5V8M16.5 5.75H21"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CreateWorkspaceIcon({ size = 18, className }: IconProps) {
  return <Users size={size} className={className} aria-hidden="true" />;
}

export function CreateDepartmentIcon({ size = 18, className }: IconProps) {
  return <FolderPlus size={size} className={className} aria-hidden="true" />;
}

export function ImportBotIcon({ size = 18, className }: IconProps) {
  return <Import size={size} className={className} aria-hidden="true" />;
}
