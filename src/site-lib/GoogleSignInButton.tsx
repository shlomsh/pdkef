import styles from './GoogleSignInButton.module.css';

/** Google's own pre-approved "Sign in with Google" button (light, pill), unaltered, from the signin-assets.zip at
    https://developers.google.com/identity/branding-guidelines. Take a new download rather than redrawing it. */
export default function GoogleSignInButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" class={styles.google} onClick={onClick}>
      <img src="/images/brand/sign-in-with-google.png" alt="Sign in with Google" width="180" height="40" />
    </button>
  );
}
