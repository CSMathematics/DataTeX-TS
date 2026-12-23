import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faBook,
  faBookOpen,
  faChalkboardUser,
  faClipboardCheck,
  faClipboardList,
  faDisplay,
  faEnvelope,
  faFile,
  faFileLines,
  faFlask,
  faGraduationCap,
  faHouse,
  faIdCard,
  faImage,
  faListCheck,
  faNewspaper,
  faPenToSquare,
  faSquareRootVariable,
} from "@fortawesome/free-solid-svg-icons";

const TEMPLATE_ICONS: Record<string, IconDefinition> = {
  "file-pen": faPenToSquare,
  "list-check": faListCheck,
  "book-open": faBookOpen,
  "clipboard-list": faClipboardList,
  "square-root-variable": faSquareRootVariable,
  house: faHouse,
  "person-chalkboard": faChalkboardUser,
  newspaper: faNewspaper,
  "graduation-cap": faGraduationCap,
  book: faBook,
  flask: faFlask,
  "file-lines": faFileLines,
  envelope: faEnvelope,
  "id-card": faIdCard,
  display: faDisplay,
  "clipboard-check": faClipboardCheck,
  image: faImage,
};

export const getTemplateIcon = (name: string): IconDefinition =>
  TEMPLATE_ICONS[name] ?? faFile;
