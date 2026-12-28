// Fictional prompts and canned transport events for the local harness only.
export const samples = [
  ["What do you like to do after school?", "I like drawing after school.", "I usually go swimming.", "I enjoy playing the flute."],
  ["Why do you like swimming?", "Because it makes me feel relaxed."],
  ["Would you rather fly or be invisible?", "I'd rather fly.", "I'd rather be invisible."],
  ["Have you ever tried fried bananas?", "No, I haven't tried them yet.", "Yes, I have."],
  ["What would you like to try in Taiwan?", "I'd love to try mango shaved ice."],
  ["I went to the beach yesterday!", "Did you go swimming?"],
  ["I lost my dog yesterday.", "I'm so sorry to hear that."],
  ["What did you do on Sunday, sorry, what will you do next Sunday?", "I might go swimming."],
  ["How long have you been doing that?", "I'm not sure how long."],
  ["Why did you choose that one?", "Could you remind me which one?"],
  ["Can you hear me?", "Yes, I can hear you."],
  ["What's your home address?", "I'd rather keep that private."],
  ["Hello!", "Hi!"],
  ["Please repeat after me. Good morning.", "Good morning."],
  ["Do you like apples? What about pears?", "I like pears."],
  ["Uh-huh."], ["Hmm."], ["What do you..."], ["Um..."], ["Oh, okay."],
]

export function sequence(full: boolean) {
  const rows = Array.from({ length: full ? 40 : 5 }, (_, i) => i % samples.length)
  return full ? [10, ...rows] : rows
}
