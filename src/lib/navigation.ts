export function navigate(path:string) {
  const url=new URL(path,location.origin);if(url.origin!==location.origin)throw new Error('External navigation is not supported.');
  history.pushState(null,'',url.pathname+url.search+url.hash);window.dispatchEvent(new PopStateEvent('popstate'));scrollTo(0,0);
}
