// Loads public/opencv.js once (about 11 MB, kept by the service worker after the first visit).
let loading = null;

export function loadOpenCv() {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `${import.meta.env.BASE_URL}opencv.js`;
      script.async = true;
      script.onerror = () => {
        loading = null;
        script.remove();
        reject(new Error('Could not load the image engine. Check your connection and try again.'));
      };
      script.onload = () => {
        // The module is "thenable", so it is wrapped in an object; otherwise awaiting it never ends.
        const done = () => resolve({ cv: window.cv });
        if (window.cv?.Mat) done();
        else window.cv.onRuntimeInitialized = done;
      };
      document.body.appendChild(script);
    });
  }
  return loading;
}
