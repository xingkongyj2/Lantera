interface IconProps {
  size?: number;
  className?: string;
}

export function CreateConversationIcon({ size = 22, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M13.5 5.5H6.2A3 3 0 0 0 3.2 8.5V21.2L7 17.6H15.5A3 3 0 0 0 18.5 14.6V10.5C15.8 10.5 13.5 8.2 13.5 5.5Z"
        fill="currentColor"
        fillOpacity="0.07"
        stroke="none"
      />
      <path d="M13.5 5.5H6.2A3 3 0 0 0 3.2 8.5V21.2L7 17.6H15.5A3 3 0 0 0 18.5 14.6V10.5" />
      <path d="M7.2 10.5H12.6" />
      <path d="M7.2 13.7H10.6" />
      <path d="M18.5 2.75V7.75M16 5.25H21" />
    </svg>
  );
}

export function CreateBotIcon({ size = 22, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M10.4 7.7C14.7 7.6 17.7 10.6 17.8 14.2C17.9 18 15.3 20.4 10.4 20.4C5.5 20.4 2.9 18 3 14.2C3.1 10.6 6.1 7.8 10.4 7.7Z"
        fill="currentColor"
        fillOpacity="0.08"
      />
      <path d="M10.4 7.7C10.4 6 10.7 4.7 11.3 3.6" strokeWidth={1.65} />
      <path d="M11.1 4.4C12.2 2.6 14.5 2.9 14.2 4.4C13.2 5.6 11.8 5.5 11.1 4.4Z" fill="currentColor" stroke="none" />
      <path d="M10.1 5.1C9 3.6 7 3.9 7.2 5.1C8.1 6.1 9.4 6 10.1 5.1Z" fill="currentColor" stroke="none" />
      <ellipse cx="8.1" cy="13.8" rx="1.05" ry="1.35" fill="currentColor" stroke="none" />
      <ellipse cx="12.7" cy="13.8" rx="1.05" ry="1.35" fill="currentColor" stroke="none" />
      <path d="M9.3 16.6Q10.4 17.4 11.5 16.6" strokeWidth={1.45} />
      <path d="M18.5 2.75V7.75M16 5.25H21" />
    </svg>
  );
}

export function CreateWorkspaceIcon({ size = 22, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12.7 11.4C13.6 10.5 14.7 10 15.9 10C18.8 10 20.6 11.9 20.6 14.6C20.6 17.4 18.8 19.3 15.6 19.3C14.4 19.3 13.3 18.9 12.5 18.2"
        fill="currentColor"
        fillOpacity="0.05"
      />
      <ellipse cx="15.9" cy="14.5" rx="0.9" ry="1.15" fill="currentColor" stroke="none" />
      <ellipse cx="18.4" cy="14.5" rx="0.9" ry="1.15" fill="currentColor" stroke="none" />
      <path
        d="M8.4 9.6C11.9 9.6 14 11.8 14.1 14.8C14.2 18 12 20 8.4 20C4.8 20 2.7 18 2.8 14.8C2.9 11.8 5 9.6 8.4 9.6Z"
        fill="currentColor"
        fillOpacity="0.09"
      />
      <path d="M8.4 9.6C8.4 8 8.7 6.9 9.2 6" strokeWidth={1.6} />
      <path d="M9 6.8C9.9 5.3 11.8 5.6 11.6 6.8C10.8 7.8 9.7 7.7 9 6.8Z" fill="currentColor" stroke="none" />
      <path d="M8.2 7.3C7.3 6.1 5.7 6.3 5.9 7.3C6.6 8.1 7.6 8 8.2 7.3Z" fill="currentColor" stroke="none" />
      <ellipse cx="6.7" cy="14.5" rx="0.95" ry="1.25" fill="currentColor" stroke="none" />
      <ellipse cx="10.1" cy="14.5" rx="0.95" ry="1.25" fill="currentColor" stroke="none" />
      <path d="M18.5 2.75V7.75M16 5.25H21" />
    </svg>
  );
}

export function CreateDepartmentIcon({ size = 22, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3.2" y="4.2" width="8.2" height="4.8" rx="1.6" fill="currentColor" fillOpacity="0.1" />
      <path d="M6.4 9V16.2A1.6 1.6 0 0 0 8 17.8H10.6" />
      <path d="M6.4 12.6H10.6" />
      <rect x="10.6" y="10.8" width="8.6" height="3.6" rx="1.3" fill="currentColor" fillOpacity="0.06" />
      <rect x="10.6" y="16" width="8.6" height="3.6" rx="1.3" fill="currentColor" fillOpacity="0.06" />
      <path d="M18.5 2.75V7.75M16 5.25H21" />
    </svg>
  );
}

export function ImportBotIcon({ size = 22, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="9" y="6.4" width="11.5" height="13.6" rx="3.4" fill="currentColor" fillOpacity="0.07" stroke="none" />
      <path d="M9 9.5A3.4 3.4 0 0 1 12.4 6.4H17.1A3.4 3.4 0 0 1 20.5 9.8V16.6A3.4 3.4 0 0 1 17.1 20H12.4A3.4 3.4 0 0 1 9 16.9" />
      <path d="M14.75 6.4C14.75 5 15 4 15.6 3.1" strokeWidth={1.55} />
      <path d="M15.4 3.8C16.4 2.3 18.3 2.6 18 3.8C17.2 4.7 16.1 4.6 15.4 3.8Z" fill="currentColor" stroke="none" />
      <path d="M14.6 4.4C13.7 3.2 12.1 3.4 12.3 4.4C13 5.2 14 5.1 14.6 4.4Z" fill="currentColor" stroke="none" />
      <ellipse cx="13.9" cy="12.7" rx="0.95" ry="1.2" fill="currentColor" stroke="none" />
      <ellipse cx="17.1" cy="12.7" rx="0.95" ry="1.2" fill="currentColor" stroke="none" />
      <path d="M14.6 15.3Q15.5 16 16.4 15.3" strokeWidth={1.4} />
      <path d="M2.8 13.2H10.8" />
      <path d="M8.3 10.7L10.9 13.2L8.3 15.7" />
    </svg>
  );
}
