import { BookSheet } from "./BookSheet";
import { WordDetailPanel, type WordDetailPanelProps } from "./WordDetailPanel";

interface WordDetailProps extends WordDetailPanelProps {
  onClose: () => void;
  navigation?: React.ReactNode;
}

export const WordDetail = ({ onClose, navigation, ...props }: WordDetailProps) => (
  <BookSheet label={props.word.word} navigation={navigation} onClose={onClose}>
    <WordDetailPanel key={props.word.id} {...props} />
  </BookSheet>
);
