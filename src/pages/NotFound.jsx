import { useNavigate } from 'react-router-dom';
import PageWrapper from '../components/ui/PageWrapper';
import NeonButton from '../components/ui/NeonButton';

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <PageWrapper>
      <div className="grid min-h-[60vh] place-items-center px-4 text-center">
        <div>
          <h1
            className="text-gradient font-display text-8xl font-black" >
            404
          </h1>
          <p className="mt-4 font-display tracking-[0.2em] text-slate-300">این بخش پیدا نشد</p>
          <p className="mt-2 text-slate-500">صفحه‌ای که دنبالش بودی جای دیگری ظاهر شده.</p>
          <NeonButton className="mt-8" onClick={() => navigate('/')}>بازگشت به پایگاه</NeonButton>
        </div>
      </div>
    </PageWrapper>
  );
}