import { LoginForm } from '@/components/LoginForm';

export const metadata = { title: 'Log in - Cutloom' };

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <LoginForm />
    </div>
  );
}
