import { BookSheet } from "../Vocabulary/BookSheet";
import { SentenceDetailPanel, type SentenceDetailPanelProps } from "./SentenceDetailPanel";

interface SentenceDetailProps extends SentenceDetailPanelProps {
  onClose: () => void;
  navigation?: React.ReactNode;
}

export const SentenceDetail = ({ onClose, navigation, ...props }: SentenceDetailProps) => (
  <BookSheet label={props.sentence.english} navigation={navigation} onClose={onClose}>
    <SentenceDetailPanel key={props.sentence.id} {...props} />
  </BookSheet>
);
