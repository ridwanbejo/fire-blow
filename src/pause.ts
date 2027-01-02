/** Control + left click leaves the game and comes back to it. Firefox on a Mac calls that a right click, the other browsers do not. */
export const leaves = ({ ctrlKey, button }: Pick<MouseEvent, 'ctrlKey' | 'button'>, browser = navigator.userAgent) => ctrlKey && (button === 0 || (button === 2 && /Mac.*Firefox/.test(browser)))
