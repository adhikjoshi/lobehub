'use client';

import { Flexbox } from '@lobehub/ui';
import { memo, useCallback } from 'react';

import { ChatList, ConversationProvider } from '@/features/Conversation';
import MessageItem from '@/features/Conversation/Messages';
import { useInitAgentConfig } from '@/hooks/useInitAgentConfig';

interface ChatAreaProps {
  agentId: string;
  topicId: string;
}

const ChatArea = memo<ChatAreaProps>(({ agentId, topicId }) => {
  useInitAgentConfig(agentId);

  const itemContent = useCallback(
    (index: number, id: string) => <MessageItem disableEditing id={id} index={index} />,
    [],
  );

  return (
    <Flexbox flex={1} style={{ overflow: 'hidden' }} onContextMenu={(e) => e.preventDefault()}>
      <ConversationProvider context={{ agentId, topicId }}>
        <Flexbox flex={1} style={{ height: '100%', position: 'relative' }}>
          <ChatList disableActionsBar itemContent={itemContent} />
        </Flexbox>
      </ConversationProvider>
    </Flexbox>
  );
});

export default ChatArea;
