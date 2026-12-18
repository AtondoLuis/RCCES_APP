import { ThemeToggle } from "@/components/theme-toggle";
import DualLoginForm from './dual-login-form';

export default function LoginPage() {
  return <div className="relative">
    <div className="absolute right-4 top-4 z-10"><ThemeToggle/></div>
    <DualLoginForm />
  </div>;
}