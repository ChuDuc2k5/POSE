import Link from 'next/link';
import Image from 'next/image';
import styles from './brand.module.css';

type IconVariant = 'navy' | 'white' | 'lavender' | 'mark' | 'mark-dark' | 'mono-navy' | 'mono-white';
type BrandLayout = 'horizontal' | 'vertical';

export function TeravaMark({ size = 40, variant = 'navy' }: { size?: number; variant?: IconVariant }) {
  const src =
    variant === 'mark'
      ? '/brand/terava-mark-light.svg'
      : variant === 'mark-dark'
        ? '/brand/terava-mark-dark.svg'
        : variant === 'mono-navy'
          ? '/brand/terava-mark-monochrome-navy.svg'
          : variant === 'mono-white'
            ? '/brand/terava-mark-monochrome-white.svg'
            : variant === 'white'
              ? '/brand/terava-icon-white.svg'
              : '/brand/terava-icon-navy.svg';

  const isStandalone =
    variant === 'mark' || variant === 'mark-dark' || variant === 'mono-navy' || variant === 'mono-white';

  return (
    <Image
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={`${styles.mark} ${isStandalone ? styles.standaloneMark : ''}`}
      unoptimized
    />
  );
}

export function Brand({
  light = false,
  href = '/',
  layout = 'horizontal',
  iconVariant,
  compactOnMobile = false,
  className = '',
}: {
  /** True when rendered on a dark Charcoal (#1B1B19) surface; false on Warm Limestone (#F1EEE8) surfaces. */
  light?: boolean;
  href?: string;
  layout?: BrandLayout;
  /** Kept for backwards compatibility with callers. */
  iconVariant?: IconVariant;
  compactOnMobile?: boolean;
  className?: string;
}) {
  void iconVariant;
  const verticalSrc = light ? '/brand/terava-vertical-dark.svg' : '/brand/terava-vertical-light.svg';

  return (
    <Link
      href={href}
      className={`${styles.brand} ${light ? styles.onDark : styles.onLight} ${layout === 'vertical' ? styles.vertical : ''} ${compactOnMobile ? styles.responsive : ''} ${className}`}
      aria-label="TERAVA Real Estate — Trang chủ"
    >
      <span className={styles.lockup}>
        {layout === 'vertical' ? (
          <Image
            src={verticalSrc}
            alt=""
            aria-hidden="true"
            width={480}
            height={340}
            className={styles.verticalImg}
            unoptimized
          />
        ) : (
          <span className={styles.wordmark}>TERAVA</span>
        )}
      </span>
      {compactOnMobile && (
        <span className={styles.compact} aria-hidden="true">
          <TeravaMark size={34} variant={light ? 'white' : 'navy'} />
        </span>
      )}
    </Link>
  );
}

export function CityIllustration({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`city ${compact ? 'city-compact' : ''}`} aria-hidden="true">
      <div className="city-sun" />
      <div className="city-cloud cloud-one" />
      <div className="city-cloud cloud-two" />
      <div className="city-ground" />
      <div className="city-building tower-one">
        {Array.from({ length: 18 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      <div className="city-building tower-two">
        {Array.from({ length: 24 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      <div className="city-building tower-three">
        {Array.from({ length: 12 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      <div className="city-tree tree-one" />
      <div className="city-tree tree-two" />
      <div className="city-path" />
    </div>
  );
}
