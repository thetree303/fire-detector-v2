import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

interface PageContainerProps {
  title: string;
  subtitle: string;
  actions?: ReactNode;
  children: ReactNode;
}

export default function PageContainer({
  title,
  subtitle,
  actions,
  children,
}: PageContainerProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
      className="w-full pb-12"
    >
      <div className="pb-6 mb-6 border-b border-secondary-soft flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-3xl md:text-5xl font-medium uppercase tracking-tighter text-black leading-none">
            {title}
          </h1>
          <p className="text-xs md:text-sm uppercase tracking-tight text-secondary">
            {subtitle}
          </p>
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
      </div>

      {children}
    </motion.div>
  );
}
