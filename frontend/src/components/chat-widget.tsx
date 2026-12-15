"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { Icon } from "@/components/ui";
import type { AssistantReply } from "@/types/api";

type Message = { id: number; from: "user" | "bot"; text: string; reply?: AssistantReply };
type Chat = {
  messages: Message[]; product: AssistantReply["product"];
  open: boolean; busy: boolean;
};

const welcome: AssistantReply = {
  kind: "answer",
  text: "Chào bạn! Mình trả lời được về sản phẩm, kết quả phân tích và gợi ý trong cửa hàng của bạn.",
  bullets: [], links: [], choices: [], product: null,
  suggestions: ["Tôi nên làm gì trước?", "Sản phẩm nào bán chậm?", "Sản phẩm nào bán chạy nhất?", "Sellens tính “bán thấp” như thế nào?"],
};
const start = (): Chat => ({
  product: null, open: false, busy: false, messages: [{ id: 0, from: "bot", text: welcome.text, reply: welcome }],
});
/** The product on the analysis page, so "sản phẩm này" means what is on screen. */
function productOnScreen() {
  if (!window.location.pathname.endsWith("/analysis")) return null;
  const id = new URLSearchParams(window.location.search).get("product");
  return id && /^[1-9]\d{0,18}$/.test(id) ? id : null;
}

export function ChatWidget() {
  // The shared shell persists across pages and is discarded on identity changes.
  const [chat, setChat] = useState(start);
  const { open, busy } = chat;
  const panelId = useId();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const log = useRef<HTMLDivElement>(null);

  const setOpen = (value: boolean) => setChat((current) => ({ ...current, open: value }));

  useEffect(() => { if (open) input.current?.focus({ preventScroll: true }); }, [open]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [chat, busy, open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      // A confirmation or form dialog handles its own Escape.
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      setOpen(false);
      launcher.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }
  function add(message: Omit<Message, "id">, busyNow: boolean, product?: AssistantReply["product"]) {
    setChat((current) => ({
      ...current,
      busy: busyNow,
      product: product ?? current.product,
      messages: [...current.messages, { ...message, id: (current.messages.at(-1)?.id ?? 0) + 1 }].slice(-40),
    }));
  }
  async function ask(question: string, chosenProduct?: string) {
    const value = question.trim();
    if (!value || busy) return;
    setText("");
    add({ from: "user", text: value }, true);
    try {
      const { data } = await api<{ data: AssistantReply }>("workspace/assistant", {
        method: "POST",
        body: JSON.stringify({
          question: chosenProduct ? "Sản phẩm này thế nào?" : value,
          product_id: chosenProduct ?? productOnScreen() ?? chat.product?.id ?? null,
        }),
      });
      add({ from: "bot", text: data.text, reply: data }, false, data.product);
    } catch (error) {
      add({ from: "bot", text: `Mình chưa trả lời được: ${(error as Error).message}` }, false);
    }
    input.current?.focus({ preventScroll: true });
  }
  const last = chat.messages.at(-1);
  return (
    <>
      <button
        ref={launcher}
        type="button"
        className="chat-launcher"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? "Đóng trợ lý Sellens" : "Hỏi trợ lý Sellens"}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? "close" : "chat"} size={22} />
        {!open && <span>Hỏi Sellens</span>}
      </button>
      {open && (
        <section
          id={panelId}
          className="chat-panel"
          role="dialog"
          aria-label="Trợ lý Sellens"
        >
          <header>
            <div>
              <strong>Trợ lý Sellens</strong>
              <small>Trả lời về cửa hàng và kết quả phân tích của bạn</small>
            </div>
            <button type="button" className="icon-button" aria-label="Xóa cuộc trò chuyện" title="Xóa cuộc trò chuyện" disabled={busy} onClick={() => setChat({ ...start(), open: true })}>
              <Icon name="refresh" size={17} />
            </button>
            <button type="button" className="icon-button" aria-label="Đóng" onClick={close}>
              <Icon name="close" size={17} />
            </button>
          </header>
          <div className="chat-log" ref={log} role="log" aria-live="polite">
            {chat.messages.map((message) => (
              <div className={`chat-message ${message.from}`} key={message.id}>
                <p>{message.text}</p>
                {!!message.reply?.bullets.length && (
                  <ul>{message.reply.bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}</ul>
                )}
                {message.reply?.links.map((link) => (
                  <Link key={link.href + link.label} href={link.href} className="text-link">
                    {link.label} <Icon name="arrow" size={13} />
                  </Link>
                ))}
                {message === last && message.reply && (
                  <div className="chat-options">
                    {message.reply.choices.map((choice) => (
                      <button type="button" key={choice.product_id} disabled={busy} onClick={() => void ask(choice.label, choice.product_id)}>
                        {choice.label}
                      </button>
                    ))}
                    {message.reply.suggestions.map((question) => (
                      <button type="button" key={question} disabled={busy} onClick={() => void ask(question)}>
                        {question}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <p className="chat-message bot">Đang tìm câu trả lời…</p>}
          </div>
          <form onSubmit={(event) => { event.preventDefault(); void ask(text); }}>
            <input
              ref={input}
              aria-label="Câu hỏi cho trợ lý"
              placeholder="Ví dụ: Sản phẩm nào bán chậm?"
              maxLength={300}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <button type="submit" className="button primary small" disabled={busy || !text.trim()}>Gửi</button>
          </form>
        </section>
      )}
    </>
  );
}
