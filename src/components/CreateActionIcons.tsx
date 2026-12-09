import { FolderPlus, Import, MessageSquarePlus, Sparkles, Users } from "lucide-react";

interface IconProps {
  size?: number;
  className?: string;
}

export function CreateConversationIcon({ size = 18, className }: IconProps) {
  return <MessageSquarePlus size={size} className={className} aria-hidden="true" />;
}

export function CreateBotIcon({ size = 18, className }: IconProps) {
  return <Sparkles size={size} className={className} aria-hidden="true" />;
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
