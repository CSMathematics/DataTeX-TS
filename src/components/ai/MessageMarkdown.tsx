import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionIcon, Button, Tooltip } from "@mantine/core";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { IconCheck, IconCopy } from "@tabler/icons-react";
import styles from "./MessageMarkdown.module.css";

type ReactMarkdownProps = React.ComponentProps<typeof ReactMarkdown>;

const REMARK_PLUGINS: ReactMarkdownProps["remarkPlugins"] = [
  remarkGfm,
  remarkMath,
];
const REHYPE_PLUGINS: ReactMarkdownProps["rehypePlugins"] = [
  [
    rehypeKatex,
    {
      strict: false,
      throwOnError: false,
      errorColor: "var(--ai-error, #e03131)",
    },
  ],
];
const NOOP_INSERT_CODE = () => {};

interface CodeBlockProps {
  language: string;
  code: string;
  onInsertCode: (code: string) => void;
}

const CodeBlock: React.FC<CodeBlockProps> = ({
  language,
  code,
  onInsertCode,
}) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeBlockHeader}>
        <span className={styles.codeLang}>{language || "code"}</span>
        <div className={styles.codeBlockActions}>
          <Tooltip label={copied ? t("ai.copied") : t("ai.copyCode")}>
            <ActionIcon
              size="xs"
              variant="subtle"
              className={`${styles.iconButton} ${copied ? styles.copied : ""}`}
              onClick={handleCopy}
              aria-label={copied ? t("ai.copied") : t("ai.copyCode")}
            >
              {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
            </ActionIcon>
          </Tooltip>
          {onInsertCode && (
            <Button
              size="compact-xs"
              variant="light"
              onClick={() => onInsertCode(code)}
            >
              {t("ai.insert")}
            </Button>
          )}
        </div>
      </div>
      <pre className={styles.codePre}>
        <code>{code}</code>
      </pre>
    </div>
  );
};

interface MessageMarkdownProps {
  content: string;
  onInsertCode?: (code: string) => void;
}

const MessageMarkdownComponent: React.FC<MessageMarkdownProps> = ({
  content,
  onInsertCode,
}) => {
  const { t } = useTranslation();
  const markdownComponents = useMemo<ReactMarkdownProps["components"]>(
    () => ({
      code(props: any) {
        const { children, className, node: _node, ...rest } = props;
        const match = /language-(\w+)/.exec(className || "");
        const codeContent = String(children).replace(/\n$/, "");
        if (match || codeContent.includes("\n")) {
          return (
            <CodeBlock
              language={match ? match[1].toUpperCase() : "CODE"}
              code={codeContent}
              onInsertCode={onInsertCode ?? NOOP_INSERT_CODE}
            />
          );
        }
        return (
          <code className={`${styles.inlineCode} ${className || ""}`} {...rest}>
            {children}
          </code>
        );
      },
      a({ children, ...props }: any) {
        return (
          <a target="_blank" rel="noopener noreferrer" {...props}>
            {children}
          </a>
        );
      },
      table({ children, ...props }: any) {
        return (
          <div
            className={styles.tableScroll}
            role="region"
            tabIndex={0}
            aria-label={t("ai.markdown.table", { defaultValue: "Table" })}
          >
            <table {...props}>{children}</table>
          </div>
        );
      },
    }),
    [onInsertCode, t],
  );

  return (
    <div className={styles.markdown}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export const MessageMarkdown = React.memo(MessageMarkdownComponent);
MessageMarkdown.displayName = "MessageMarkdown";
