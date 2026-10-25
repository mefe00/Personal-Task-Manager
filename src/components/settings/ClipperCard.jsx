import { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { Scissors, Copy } from 'lucide-react'
import toast from 'react-hot-toast'

const STEP = 'flex gap-3 text-sm text-slate-600 dark:text-slate-300'
const NUMBER =
  'grid place-items-center w-6 h-6 shrink-0 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-bold'

// The same clip format the extension sends (see extension/background.js).
const bookmarklet = (origin) =>
  `javascript:(()=>{const s=getSelection(),n=s.anchorNode,e=n&&(n.nodeType===1?n:n.parentElement),t=s.toString().slice(0,200000);` +
  `const c=t?{type:'selection',url:location.href,title:document.title,text:t,code:!!(e&&e.closest('pre,code'))}:{type:'page',url:location.href,title:document.title};` +
  `window.open('${origin}/clip#'+encodeURIComponent(JSON.stringify(c)),'planning-clip','popup,width=520,height=720')})()`

/**
 * ClipperCard - How to send things from any site into the notebook: the
 * "Send to Planning" bookmarklet (works right away in every browser) and the
 * browser extension in the repository's extension/ folder (context menu,
 * toolbar button, Alt+Shift+S).
 */
export default function ClipperCard() {
  const link = useRef(null)
  const origin = window.location.origin

  // Set outside React: it refuses javascript: URLs in href.
  useEffect(() => {
    link.current?.setAttribute('href', bookmarklet(origin))
  }, [origin])

  const copyOrigin = async () => {
    try {
      await navigator.clipboard.writeText(origin)
      toast.success('Address copied')
    } catch {
      toast.error('Could not copy the address')
    }
  }

  return (
    <motion.section
      id="clipper"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.27 }}
      className="panel rounded-2xl p-6 scroll-mt-28"
    >
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-[#ff9f0a]/15 text-[#ff9f0a]">
          <Scissors className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Web clipper</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Send selections, code, links and images from any site, including ChatGPT, Gemini or Claude, to Notes.
          </p>
        </div>
      </div>

      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Bookmarklet (works right away)</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Drag this button to your bookmarks bar. On any page, select something and click the bookmark.
      </p>
      <a
        ref={link}
        onClick={(e) => {
          e.preventDefault()
          toast('Drag it to the bookmarks bar instead of clicking it here')
        }}
        className="mt-3 inline-flex items-center gap-2 h-10 px-4 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-grab"
      >
        <Scissors className="w-4 h-4" />
        Send to Planning
      </a>

      <h3 className="mt-6 text-sm font-semibold text-slate-800 dark:text-slate-200">Browser extension (right-click menu, Alt+Shift+S)</h3>
      <ol className="mt-2 space-y-2">
        <li className={STEP}>
          <span className={NUMBER}>1</span>
          <span>
            Chrome, Edge, Brave: open <code className="px-1 rounded bg-well text-[13px]">chrome://extensions</code>, turn on
            Developer mode, choose “Load unpacked” and pick the <code className="px-1 rounded bg-well text-[13px]">extension</code>{' '}
            folder of this project.
          </span>
        </li>
        <li className={STEP}>
          <span className={NUMBER}>2</span>
          <span>
            Firefox: open <code className="px-1 rounded bg-well text-[13px]">about:debugging#/runtime/this-firefox</code>, choose
            “Load Temporary Add-on” and pick <code className="px-1 rounded bg-well text-[13px]">extension/manifest.json</code>. It
            stays until Firefox restarts; a signed copy from addons.mozilla.org stays for good.
          </span>
        </li>
        <li className={STEP}>
          <span className={NUMBER}>3</span>
          <span className="min-w-0">
            In the extension’s options, set the Planning address to{' '}
            <button onClick={copyOrigin} className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              {origin}
              <Copy className="w-3.5 h-3.5" />
            </button>{' '}
            (the default is http://localhost:5173).
          </span>
        </li>
      </ol>
      <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
        A clip opens a small Planning window in this browser, using the account signed in here. Choose the project and tags,
        and it lands in Notes.
      </p>
    </motion.section>
  )
}
