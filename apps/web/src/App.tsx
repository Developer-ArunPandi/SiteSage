import { BRAND } from '@sitesage/shared';

export function App() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '2rem',
        backgroundColor: BRAND.colors.background,
        color: BRAND.colors.text,
      }}
    >
      <section
        style={{
          maxWidth: '32rem',
          width: '100%',
          padding: '2rem',
          borderRadius: '0.75rem',
          backgroundColor: BRAND.colors.surface,
          border: '1px solid rgba(148, 163, 184, 0.2)',
        }}
      >
        <h1 style={{ margin: '0 0 0.5rem', fontSize: '1.75rem', fontWeight: 700 }}>{BRAND.name}</h1>
        <p style={{ margin: '0 0 1.25rem', color: BRAND.colors.accent }}>{BRAND.tagline}</p>
        <p style={{ margin: 0, color: BRAND.colors.muted, lineHeight: 1.5 }}>
          Repository foundation initialized. UI design system and core platform modules will be
          added in subsequent phases.
        </p>
      </section>
    </main>
  );
}
