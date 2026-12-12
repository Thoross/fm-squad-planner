// Browser-mode specs run with CSS animations and transitions off. A
// zero-length animation still fires `animationend`, so bits-ui's presence
// logic unmounts at once instead of after the exit animation.
const style = document.createElement('style')
style.textContent = `*, *::before, *::after {
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  transition-duration: 0s !important;
  transition-delay: 0s !important;
}`
document.head.append(style)
