import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

// 獨立成檔供 NoteViewer 延後載入：排版套件不小，只有打開備忘錄才用得到。
// 不開放 raw HTML（react-markdown 預設即安全，未加 rehype-raw）
export default function Markdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
}
