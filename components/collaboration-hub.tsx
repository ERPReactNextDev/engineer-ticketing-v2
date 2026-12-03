"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { 
  MessageSquare, Send, X, Minus, Search, ImagePlus, 
  Loader2, Reply, CornerDownRight, ChevronDown, Activity, CheckCircle2,
  Eye, Heart, ThumbsUp, Smile, Lock
} from "lucide-react";
import { dbCollab } from "@/lib/firebase"; 
import { doc, updateDoc, serverTimestamp, arrayUnion, onSnapshot, setDoc, deleteDoc } from "firebase/firestore";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SeenByDialog } from "@/components/seen-by-dialog";
import { isVisibleChatMessage } from "@/lib/chat-message-visibility";
import {
  getJobRequestChatMessages,
  getJobRequestSupabaseClient,
  parseJobRequestChatMessages,
  saveJobRequestChatMessages,
} from "@/lib/job-request-supabase";
import {
  getAppointmentSupabaseClient,
  getSiteVisitChatMessages,
  parseSiteVisitChatMessages,
  saveSiteVisitChatMessages,
} from "@/lib/appointment-supabase";
import {
  getDialuxChatMessages,
  getDialuxSupabaseClient,
  parseDialuxChatMessages,
  saveDialuxChatMessages,
} from "@/lib/dialux-supabase";
import {
  getProductCertificateChatMessages,
  getProductCertificateSupabaseClient,
  parseProductCertificateChatMessages,
  saveProductCertificateChatMessages,
} from "@/lib/product-certificate-chat";

const EngiConnectLogo = () => (
  <div className="flex items-center justify-center size-9 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-xl shadow-lg rotate-3">
    <div className="relative flex items-center justify-center size-full">
      <Activity size={18} className="text-white animate-pulse" />
      <div className="absolute inset-0 border-2 border-white/20 rounded-xl scale-90" />
    </div>
  </div>
);

interface Message {
  id: string; 
  text: string;
  senderId: string;
  senderName: string;
  senderImage?: string;
  role: string;
  time: string;
  isResolved?: boolean;
  isSystem?: boolean; // Added for System Messages feature
  imageUrl?: string;
  seenBy?: string[]; 
  reactions?: Record<string, string[]>; 
  replyTo?: {
    text: string;
    senderName: string;
    senderId?: string;
    originalMsgId?: string; 
  } | null;
  isPrivate?: boolean;
  privateRecipientId?: string;
  privateRecipientName?: string;
}

interface CollaborationHubProps {
  requestId: string;
  spfNumber: string;
  collectionName: string;
  messages: Message[];
  currentUserId: string;
  userName: string;
  profilePicture?: string;
  userRole: string;
  status: string;
  title?: string;
  userDepartment?: string;
}

function isChatMessage(value: unknown): value is Message {
  if (!value || typeof value !== "object") return false;
  const message = value as Partial<Message>;
  return typeof message.id === "string"
    && typeof message.text === "string"
    && typeof message.senderId === "string"
    && typeof message.senderName === "string"
    && typeof message.time === "string";
}

function parseSupabaseChatMessages(collectionName: string, value: unknown): Message[] {
  const parsed = collectionName === "job_requests"
    ? parseJobRequestChatMessages(value)
    : collectionName === "appointments"
      ? parseSiteVisitChatMessages(value)
      : collectionName === "product_certificate_request"
        ? parseProductCertificateChatMessages(value)
        : parseDialuxChatMessages(value);
  return parsed.filter(isChatMessage);
}

async function getSupabaseChatMessages(collectionName: string, id: string): Promise<Message[]> {
  const messages = collectionName === "job_requests"
    ? await getJobRequestChatMessages(id)
    : collectionName === "appointments"
      ? await getSiteVisitChatMessages(id)
      : collectionName === "product_certificate_request"
        ? await getProductCertificateChatMessages(id)
        : await getDialuxChatMessages(id);
  return messages.filter(isChatMessage);
}

async function saveSupabaseChatMessages(collectionName: string, id: string, messages: Message[]): Promise<void> {
  if (collectionName === "job_requests") return saveJobRequestChatMessages(id, messages);
  if (collectionName === "appointments") return saveSiteVisitChatMessages(id, messages);
  if (collectionName === "product_certificate_request") return saveProductCertificateChatMessages(id, messages);
  return saveDialuxChatMessages(id, messages);
}

export function CollaborationHub({
  requestId,
  spfNumber,
  collectionName,
  messages = [],
  currentUserId,
  userName,
  profilePicture,
  userRole,
  status,
  title = "dsiconnect",
  userDepartment
}: CollaborationHubProps) {
  const isSupabaseJobRequest = collectionName === "job_requests";
  const isSupabaseAppointment = collectionName === "appointments";
  const isSupabaseDialux = collectionName === "dialux_requests";
  const isSupabaseProductCertificate = collectionName === "product_certificate_request";
  const isSupabaseChat = isSupabaseJobRequest || isSupabaseAppointment || isSupabaseDialux || isSupabaseProductCertificate;
  const effectiveDocId = isSupabaseAppointment || isSupabaseDialux || isSupabaseProductCertificate ? requestId : spfNumber;
  
  // Debug logging
  React.useEffect(() => {
    console.log('🔵 CollaborationHub mounted:', {
      requestId,
      spfNumber,
      effectiveDocId,
      collectionName,
      documentPath: `${collectionName}/${effectiveDocId}`
    });
  }, [requestId, spfNumber, effectiveDocId, collectionName]);
  const [chatMessage, setChatMessage] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [lastSeenTime, setLastSeenTime] = useState<number>(Date.now());
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [showReplyDialog, setShowReplyDialog] = useState(false);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  
  // New States for Features
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [userNamesMap, setUserNamesMap] = useState<Record<string, { firstName: string; lastName: string; userName: string; profilePicture?: string; department?: string }>>({});
  const [localMessages, setLocalMessages] = useState<Message[]>(() => (
    isSupabaseJobRequest
      ? parseJobRequestChatMessages(messages).filter(isChatMessage)
      : isSupabaseAppointment
        ? parseSiteVisitChatMessages(messages).filter(isChatMessage)
        : isSupabaseProductCertificate
          ? parseProductCertificateChatMessages(messages).filter(isChatMessage)
        : isSupabaseDialux
          ? parseDialuxChatMessages(messages).filter(isChatMessage)
        : messages
  ));
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const unreadRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isAtBottom = useRef(true);
  const prevMessagesCount = useRef(localMessages.length);
  const prevStatus = useRef(status); // For System Messages detection
  const sentSound = useRef<HTMLAudioElement | null>(null);
  const receivedSound = useRef<HTMLAudioElement | null>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    sentSound.current = new Audio("https://assets.mixkit.co/active_storage/sfx/2354/2354-preview.mp3");
    receivedSound.current = new Audio("https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3");
    if (sentSound.current) sentSound.current.volume = 0.3;
    if (receivedSound.current) receivedSound.current.volume = 0.3;
  }, []);

  // FEATURE: TYPING INDICATORS (WRITE)
  useEffect(() => {
    if (isSupabaseChat) return;
    const typingRef = doc(dbCollab, "typing_indicators", `${effectiveDocId}_${currentUserId}`);
    if (chatMessage.length > 0) {
      setDoc(typingRef, { userName, updatedAt: serverTimestamp() });
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => deleteDoc(typingRef), 3000);
    } else {
      deleteDoc(typingRef);
    }
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      deleteDoc(typingRef);
    };
  }, [chatMessage, effectiveDocId, currentUserId, userName, isSupabaseChat]);

  // FEATURE: REAL-TIME MESSAGE LISTENING
  useEffect(() => {
    if (isSupabaseChat) {
      let active = true;
      let fallbackTimer: ReturnType<typeof setInterval> | undefined;

      const loadMessages = async () => {
        try {
          const storedMessages = await getSupabaseChatMessages(collectionName, effectiveDocId);
          if (active) setLocalMessages(storedMessages);
        } catch (error) {
          console.error("Error loading Supabase chat messages:", error);
          if (active) toast.error("Unable to load chat messages.");
        }
      };

      const startFallbackPolling = () => {
        if (fallbackTimer) return;
        fallbackTimer = setInterval(() => void loadMessages(), 3000);
      };

      const supabase = isSupabaseJobRequest
        ? getJobRequestSupabaseClient()
        : isSupabaseAppointment
          ? getAppointmentSupabaseClient()
          : isSupabaseProductCertificate
            ? getProductCertificateSupabaseClient()
            : getDialuxSupabaseClient();
      if (!supabase) {
        console.error("Supabase chat is not configured.");
        startFallbackPolling();
        void loadMessages();
        return () => {
          active = false;
          if (fallbackTimer) clearInterval(fallbackTimer);
        };
      }

      void loadMessages();
      const channel = supabase
        .channel(`${isSupabaseJobRequest ? "job-request" : isSupabaseAppointment ? "site-visit" : isSupabaseProductCertificate ? "product-certificate" : "dialux"}-chat-${effectiveDocId}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: isSupabaseJobRequest
              ? "job_requests"
              : isSupabaseAppointment
                ? "appointments"
                : isSupabaseProductCertificate
                  ? "product_certificate_request"
                  : "dialux_request",
            filter: `id=eq.${effectiveDocId}`,
          },
          (payload) => {
            if (!active) return;
            try {
              const updated = (payload.new as { messages?: unknown }).messages;
              const parsedMessages = parseSupabaseChatMessages(collectionName, updated);
              setLocalMessages(parsedMessages.filter(isChatMessage));
            } catch (error) {
              console.error("Error reading updated Supabase chat messages:", error);
              toast.error("Unable to read updated chat messages.");
            }
          }
        )
        .subscribe((subscriptionStatus, error) => {
          if (!active) return;
          if (subscriptionStatus === "SUBSCRIBED") {
            setIsRealtimeConnected(true);
            if (!isSupabaseAppointment && !isSupabaseProductCertificate && fallbackTimer) {
              clearInterval(fallbackTimer);
              fallbackTimer = undefined;
            }
            return;
          }

          setIsRealtimeConnected(false);
          startFallbackPolling();
          if (subscriptionStatus === "CHANNEL_ERROR" || subscriptionStatus === "TIMED_OUT") {
            console.error("Supabase chat subscription failed:", error ?? subscriptionStatus);
          }
        });

      if (isSupabaseAppointment || isSupabaseDialux || isSupabaseProductCertificate) startFallbackPolling();

      return () => {
        active = false;
        setIsRealtimeConnected(false);
        if (fallbackTimer) clearInterval(fallbackTimer);
        void supabase.removeChannel(channel);
      };
    }

    const docRef = doc(dbCollab, collectionName, effectiveDocId);
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const fetchedMessages = data.messages || [];
        setLocalMessages(fetchedMessages);
      } else {
        // Document doesn't exist yet, set empty messages
        setLocalMessages([]);
      }
    }, (error) => {
      console.error("Error listening to messages:", error);
    });

    return () => unsubscribe();
  }, [effectiveDocId, collectionName, isSupabaseChat, isSupabaseJobRequest, isSupabaseAppointment, isSupabaseDialux, isSupabaseProductCertificate]);

  // Update localMessages when prop messages change (for initial load)
  useEffect(() => {
    if (isSupabaseChat) return;
    if (messages.length > 0 && localMessages.length === 0) {
      setLocalMessages(messages);
    }
  }, [messages, isSupabaseChat, localMessages.length]);

  // FEATURE: SYSTEM MESSAGES (STATUS CHANGE)
  useEffect(() => {
    if (prevStatus.current !== status && status !== "PENDING" && status !== "JR FORM FORWARD TO ENGINEERING") {
      const injectSystemMessage = async () => {
        try {
          if (isSupabaseChat) {
            const updatedMessages = [
              ...localMessages,
              {
                id: `sys-${Date.now()}`,
                text: `PROJECT STATUS UPDATED TO: ${status}`,
                senderId: "system",
                senderName: "System",
                role: "system",
                time: new Date().toISOString(),
                isSystem: true,
                seenBy: [currentUserId],
              },
            ];
            await saveSupabaseChatMessages(collectionName, effectiveDocId, updatedMessages);
            setLocalMessages(updatedMessages);
            return;
          }
          const docRef = doc(dbCollab, collectionName, effectiveDocId);
          await updateDoc(docRef, {
            messages: arrayUnion({
              id: `sys-${Date.now()}`,
              text: `PROJECT STATUS UPDATED TO: ${status}`,
              senderId: "system",
              senderName: "System",
              role: "system",
              time: new Date().toISOString(),
              isSystem: true,
              seenBy: [currentUserId]
            })
          });
        } catch (e) { console.error("System message failed", e); }
      };
      injectSystemMessage();
    }
    prevStatus.current = status;
  }, [status, effectiveDocId, collectionName, currentUserId, isSupabaseChat, localMessages]);

  // FEATURE: MARK MESSAGES AS SEEN
  useEffect(() => {
    if (isOpen && localMessages.length > 0) {
      const markAsSeen = async () => {
        const needsUpdate = localMessages.some(
          msg => msg.senderId !== currentUserId &&
                 !msg.seenBy?.includes(currentUserId) &&
                 canSeePrivateMessage(msg)
        );

        if (needsUpdate) {
          try {
            const updatedMessages = localMessages.map(msg => {
              if (msg.senderId !== currentUserId &&
                  !msg.seenBy?.includes(currentUserId) &&
                  canSeePrivateMessage(msg)) {
                return { ...msg, seenBy: [...(msg.seenBy || []), currentUserId] };
              }
              return msg;
            });
            if (isSupabaseChat) {
              await saveSupabaseChatMessages(collectionName, effectiveDocId, updatedMessages);
            } else {
              const docRef = doc(dbCollab, collectionName, effectiveDocId);
              await updateDoc(docRef, { messages: updatedMessages });
            }
          } catch (e) {
            console.error("Failed to update seen status", e);
          }
        }
      };
      markAsSeen();
    }
  }, [isOpen, localMessages, currentUserId, effectiveDocId, collectionName, userDepartment, isSupabaseChat]);

  // FEATURE: FETCH USER NAMES FOR SEEN BY - Only fetch missing users, use memoization
  useEffect(() => {
    const fetchUserNames = async () => {
      const allSeenByIds = new Set<string>();
      localMessages.forEach(msg => {
        msg.seenBy?.forEach(id => allSeenByIds.add(id));
      });

      const idsToFetch = Array.from(allSeenByIds).filter(id => !userNamesMap[id]);

      if (idsToFetch.length > 0) {
        try {
          const response = await fetch("/api/get-users-by-ids", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userIds: idsToFetch })
          });

          if (response.ok) {
            const data = await response.json();
            setUserNamesMap(prev => ({ ...prev, ...data.users }));
          }
        } catch (error) {
          console.error("Failed to fetch user names:", error);
        }
      }
    };

    if (localMessages.length > 0) {
      fetchUserNames();
    }
  }, [localMessages]); // Only depend on localMessages, NOT userNamesMap

  const scrollToMessage = (msgId: string) => {
    const element = document.getElementById(`msg-${msgId}`);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add("ring-2", "ring-blue-400", "ring-offset-2", "rounded-xl");
      setTimeout(() => {
        element.classList.remove("ring-2", "ring-blue-400", "ring-offset-2", "rounded-xl");
      }, 2000);
    } else {
      toast.error("Message not found in history");
    }
  };

  const unreadCount = useMemo(() => {
    return localMessages.filter(msg =>
      isVisibleChatMessage(msg) &&
      msg.senderId !== currentUserId &&
      !msg.seenBy?.includes(currentUserId)
    ).length;
  }, [localMessages, currentUserId]);

  const firstUnreadIndex = useMemo(() => {
    return localMessages.filter(isVisibleChatMessage).findIndex(msg =>
      msg.senderId !== currentUserId && !msg.seenBy?.includes(currentUserId)
    );
  }, [localMessages, currentUserId]);

  // Function to check if user can see private messages
  const canSeePrivateMessage = (msg: Message) => {
    if (!msg.isPrivate) return true;
    
    // Message sender can always see their own private messages
    if (msg.senderId === currentUserId) return true;
    
    // Private message recipient can see it
    if (msg.privateRecipientId === currentUserId) return true;
    
    // IT department can see all private messages
    if (userDepartment === "IT") return true;
    
    return false;
  };

  const filteredMessages = useMemo(() => {
    const visibleMessages = localMessages.filter(
      (message) => isVisibleChatMessage(message) && canSeePrivateMessage(message)
    );
    if (!searchQuery) return visibleMessages;
    return visibleMessages.filter(m => m.text?.toLowerCase().includes(searchQuery.toLowerCase()));
  }, [localMessages, searchQuery, currentUserId, userDepartment]);

  // FEATURE: MENTION SUPPORT (RENDER LOGIC)
  const renderMessageText = (text: string) => {
    const mentionRegex = /(@[a-zA-Z0-9 ]+)/g;
    const parts = text.split(mentionRegex);
    return parts.map((part, i) => {
      if (part.match(mentionRegex)) {
        const isMe = part.toLowerCase() === `@${userName.toLowerCase()}`;
        return (
          <span key={i} className={cn(
            "font-black px-1.5 py-0.5 rounded-md",
            isMe ? "bg-yellow-400 text-slate-900" : "bg-blue-500/20 text-blue-100"
          )}>
            {part}
          </span>
        );
      }
      return part;
    });
  };

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior });
      setLastSeenTime(Date.now());
    }
  }, []);

  const handleScroll = () => {
    if (scrollRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
      const distanceToBottom = scrollHeight - scrollTop - clientHeight;
      isAtBottom.current = distanceToBottom < 50;
      setShowScrollButton(distanceToBottom > 100); 
      if (isAtBottom.current && isOpen) setLastSeenTime(Date.now());
    }
  };

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        if (unreadRef.current) unreadRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
        else scrollToBottom("auto");
      }, 200);
    }
  }, [isOpen, scrollToBottom]);

  useEffect(() => {
    if (localMessages.length > prevMessagesCount.current) {
      const lastMsg = localMessages[localMessages.length - 1];
      if (lastMsg.senderId !== currentUserId && isOpen) {
        receivedSound.current?.play().catch(() => {});
      }
    }
    prevMessagesCount.current = localMessages.length;
  }, [localMessages, currentUserId, isOpen]);

  const sendChat = async (isPrivate = false, recipientId?: string, recipientName?: string) => {
    if (!chatMessage.trim() || isSending) return;
    setIsSending(true);
    const content = chatMessage;
    const currentReply = replyingTo;
    setChatMessage(""); 
    setReplyingTo(null);

    try {
      const newMessage: Message = {
        id: Math.random().toString(36).substring(2, 11),
        text: content,
        senderId: currentUserId,
        senderName: userName, 
        senderImage: profilePicture || "",
        role: userRole,
        time: new Date().toISOString(),
        isResolved: false,
        seenBy: [currentUserId],
        reactions: {},
        replyTo: currentReply ? {
          text: currentReply.text,
          senderName: currentReply.senderName,
          originalMsgId: currentReply.id
        } : null
      };

      // Only add private fields if the message is private
      if (isPrivate) {
        newMessage.isPrivate = true;
        newMessage.privateRecipientId = recipientId;
        newMessage.privateRecipientName = recipientName;
      }

      if (isSupabaseChat) {
        const updatedMessages = [...localMessages, newMessage];
        setLocalMessages(updatedMessages);
        try {
          await saveSupabaseChatMessages(collectionName, effectiveDocId, updatedMessages);
        } catch (error) {
          setLocalMessages((current) => current.filter((message) => message.id !== newMessage.id));
          throw error;
        }
      } else {
        const docRef = doc(dbCollab, collectionName, effectiveDocId);
        try {
          await updateDoc(docRef, {
            messages: arrayUnion(newMessage),
            updatedAt: serverTimestamp()
          });
        } catch (docError: unknown) {
          // If document doesn't exist, create it
          const code = typeof docError === "object" && docError !== null && "code" in docError
            ? docError.code
            : undefined;
          if (code === "not-found") {
            await setDoc(docRef, {
              messages: [newMessage],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
          } else {
            throw docError;
          }
        }
      }
      sentSound.current?.play().catch(() => {});
      setLastSeenTime(Date.now());
      setTimeout(() => scrollToBottom("auto"), 100);
    } catch (e) {
      console.error("Chat send error:", e);
      toast.error(e instanceof Error ? `Message failed to send: ${e.message}` : "Message failed to send.");
      setChatMessage(content);
    } finally {
      setIsSending(false);
    }
  };

  const toggleReaction = async (msgId: string, emoji: string) => {
    try {
      const updatedMessages = localMessages.map(m => {
        if (m.id === msgId) {
          const reactions = { ...(m.reactions || {}) };
          const users = reactions[emoji] || [];
          reactions[emoji] = users.includes(currentUserId)
            ? users.filter(id => id !== currentUserId)
            : [...users, currentUserId];
          return { ...m, reactions };
        }
        return m;
      });
      if (isSupabaseChat) {
        await saveSupabaseChatMessages(collectionName, effectiveDocId, updatedMessages);
      } else {
        const docRef = doc(dbCollab, collectionName, effectiveDocId);
        await updateDoc(docRef, { messages: updatedMessages });
      }
      setLocalMessages(updatedMessages);
      setActiveMessageId(null);
    } catch (e) {
      toast.error("Reaction failed");
    }
  };

  const toggleResolve = async (msgId: string) => {
    try {
      const updatedMessages = localMessages.map(m =>
        m.id === msgId ? { ...m, isResolved: !m.isResolved } : m
      );
      if (isSupabaseChat) {
        await saveSupabaseChatMessages(collectionName, effectiveDocId, updatedMessages);
      } else {
        const docRef = doc(dbCollab, collectionName, effectiveDocId);
        await updateDoc(docRef, { messages: updatedMessages });
      }
      setLocalMessages(updatedMessages);
      toast.success("Status updated");
      setActiveMessageId(null);
    } catch (e) {
      toast.error("Failed to update");
    }
  };

  return (
    <div data-job-request-chat className="fixed bottom-6 right-6 z-[100]">
      <Popover open={isOpen} onOpenChange={(val) => {
        setIsOpen(val);
        if (!val) {
          setLastSeenTime(Date.now());
          setActiveMessageId(null);
        }
      }}>
        <PopoverTrigger asChild>
          <button className={cn(
            "h-16 w-16 rounded-full shadow-2xl transition-all duration-300 hover:scale-110 border-4 border-white relative flex items-center justify-center text-white outline-none",
            isOpen ? "bg-slate-900 rotate-90" : "bg-blue-600"
          )}>
            {isOpen ? <X size={28} /> : <MessageSquare size={28} />}
            {unreadCount > 0 && !isOpen && (
              <span className="absolute -top-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white border-2 border-white animate-bounce">
                {unreadCount}
              </span>
            )}
          </button>
        </PopoverTrigger>

        <PopoverContent data-job-request-chat side="top" align="end" sideOffset={20} className="w-[380px] p-0 border-none shadow-2xl rounded-[32px] overflow-hidden max-w-[95vw]">
          <div className="flex flex-col h-[580px] bg-[#f8fafc] max-h-[85vh] relative">
            
            <div className="p-5 bg-slate-900 text-white shrink-0">
              <div className="flex justify-between items-center mb-2">
                <div className="flex items-center gap-3">
                  <EngiConnectLogo />
                  <div>
                    <h3 className="text-sm font-bold tracking-tight text-white uppercase">{title}</h3>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <div className={cn(
                        "size-1.5 rounded-full",
                        !isSupabaseChat || isRealtimeConnected
                          ? "bg-green-400 animate-pulse"
                          : "bg-amber-400"
                      )} />
                      <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider">
                        {isSupabaseChat ? (isRealtimeConnected ? "Supabase Live" : "Checking Messages") : "Online"}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400 hover:text-white rounded-full" onClick={() => setIsSearching(!isSearching)}>
                    <Search size={18} />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9 text-slate-400 hover:text-white rounded-full" onClick={() => setIsOpen(false)}>
                    <Minus size={20} />
                  </Button>
                </div>
              </div>
              {isSearching && (
                <input
                  autoFocus
                  className="w-full bg-white/10 border-none rounded-xl px-4 py-2 text-xs text-white placeholder:text-slate-500 outline-none ring-1 ring-white/20 focus:ring-blue-500"
                  placeholder="Search project history..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              )}
            </div>

            <div 
              ref={scrollRef} 
              onScroll={handleScroll} 
              onClick={() => setActiveMessageId(null)} 
              className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#f1f5f9]/50 scroll-smooth"
            >
              {filteredMessages.map((msg, i) => {
                // FEATURE: SYSTEM MESSAGE RENDER
                if (msg.isSystem) {
                  return (
                    <div key={msg.id} className="flex justify-center my-4">
                      <span className="px-4 py-1.5 bg-slate-200/50 text-slate-500 text-[10px] font-black uppercase rounded-full tracking-widest border border-slate-200">
                        {msg.text}
                      </span>
                    </div>
                  );
                }

                const isMe = msg.senderId === currentUserId;
                const isFirstUnread = i === firstUnreadIndex;
                const isActive = activeMessageId === msg.id;

                return (
                  <React.Fragment key={msg.id}>
                    {isFirstUnread && (
                      <div ref={unreadRef} className="flex items-center justify-center my-6">
                        <span className="px-4 py-1 bg-blue-100 text-blue-600 text-[9px] font-black uppercase rounded-full border border-blue-200">
                          New Messages Below
                        </span>
                      </div>
                    )}

                    <div 
                      id={`msg-${msg.id}`} 
                      className={cn("flex gap-3 group relative transition-all duration-300", isMe ? "flex-row-reverse" : "flex-row")}
                    >
                      <Avatar className="h-9 w-9 shrink-0 self-end border-2 border-white shadow-sm">
                        <AvatarImage src={isMe ? profilePicture : msg.senderImage} className="object-cover" />
                        <AvatarFallback className="bg-blue-600 text-[10px] text-white">{(msg.senderName || "U").charAt(0)}</AvatarFallback>
                      </Avatar>

                      <div className={cn("flex flex-col gap-1 max-w-[75%]", isMe ? "items-end" : "items-start")}>
                        {!isMe && <span className="text-[10px] text-slate-500 font-bold ml-1">{msg.senderName}</span>}
                        <div 
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveMessageId(isActive ? null : msg.id);
                          }}
                          className={cn(
                            "px-4 py-2.5 text-[13px] shadow-sm relative transition-all duration-300 cursor-pointer touch-manipulation",
                            isMe ? "bg-blue-600 text-white rounded-2xl rounded-br-none" : "bg-white text-slate-800 rounded-2xl rounded-bl-none",
                            msg.isResolved && "opacity-60 grayscale-[0.5]",
                            isActive && "ring-2 ring-blue-400 ring-offset-1"
                          )}
                        >
                          <div className={cn(
                            "absolute -top-10 flex items-center gap-1 transition-all z-20 bg-white shadow-xl rounded-full p-1 border border-slate-100",
                            (isActive) ? "opacity-100 scale-100 visible" : "opacity-0 scale-95 invisible group-hover:opacity-100 group-hover:scale-100 group-hover:visible",
                            isMe ? "right-0" : "left-0"
                          )}>
                            <button onClick={(e) => { e.stopPropagation(); toggleReaction(msg.id, "👍"); }} className="p-1.5 hover:bg-slate-50 rounded-full transition-colors"><ThumbsUp size={14} className="text-blue-500" /></button>
                            <button onClick={(e) => { e.stopPropagation(); toggleReaction(msg.id, "❤️"); }} className="p-1.5 hover:bg-slate-50 rounded-full transition-colors"><Heart size={14} className="text-red-500" /></button>
                            <button onClick={(e) => { e.stopPropagation(); toggleReaction(msg.id, "😊"); }} className="p-1.5 hover:bg-slate-50 rounded-full transition-colors"><Smile size={14} className="text-yellow-500" /></button>
                            <div className="w-px h-4 bg-slate-200 mx-1" />
                            <button 
                              onClick={(e) => { e.stopPropagation(); setReplyingTo(msg); setActiveMessageId(null); }} 
                              className="p-1.5 hover:bg-slate-50 rounded-full text-slate-600"
                            >
                              <Reply size={14} />
                            </button>
                            <button 
                              onClick={(e) => { e.stopPropagation(); toggleResolve(msg.id); }} 
                              className="p-1.5 hover:bg-slate-50 rounded-full text-green-600"
                            >
                              <CheckCircle2 size={14} />
                            </button>
                          </div>

                          {msg.isResolved && (
                            <div className="flex items-center gap-1 mb-1 text-[9px] font-black uppercase text-green-500 bg-green-50 px-2 py-0.5 rounded-full w-fit">
                              <CheckCircle2 size={10} /> Resolved
                            </div>
                          )}

                          {msg.isPrivate && (
                            <div className="flex items-center gap-1 mb-1 text-[9px] font-black uppercase text-purple-600 bg-purple-50 px-2 py-0.5 rounded-full w-fit">
                              <Lock size={10} /> Private to {msg.privateRecipientName}
                            </div>
                          )}

                          {msg.replyTo && (
                            <div 
                              onClick={(e) => {
                                e.stopPropagation();
                                if (msg.replyTo?.originalMsgId) scrollToMessage(msg.replyTo.originalMsgId);
                              }}
                              className="mb-2 p-2 bg-black/10 rounded-lg text-[10px] opacity-90 border-l-2 border-white/50 cursor-pointer hover:bg-black/20 transition-all"
                            >
                              <p className="font-bold truncate text-inherit opacity-70">{msg.replyTo.senderName}</p>
                              <p className="truncate line-clamp-1 italic text-inherit">&quot;{msg.replyTo.text}&quot;</p>
                            </div>
                          )}
                          
                          {/* UPDATED: MENTION RENDERING */}
                          <p className="whitespace-pre-wrap leading-relaxed">{renderMessageText(msg.text)}</p>
                          
                          {msg.reactions && Object.entries(msg.reactions).some(([_, users]) => users.length > 0) && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {Object.entries(msg.reactions).map(([emoji, users]) => users.length > 0 && (
                                <span key={emoji} className="bg-white/20 backdrop-blur-sm px-1.5 py-0.5 rounded-full text-[10px] border border-white/10">
                                  {emoji} {users.length}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className={cn("flex items-center justify-end gap-1 text-[9px] mt-1 opacity-60 font-medium", isMe ? "text-blue-100" : "text-slate-400")}>
                            {new Date(msg.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            <SeenByDialog 
                              seenByIds={msg.seenBy || []}
                              userNamesMap={userNamesMap}
                              isMe={isMe}
                              currentUserId={currentUserId}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>

            {showScrollButton && (
              <button 
                onClick={() => scrollToBottom()}
                className="absolute bottom-28 right-6 h-11 w-11 bg-white border border-slate-200 rounded-full shadow-2xl flex items-center justify-center text-blue-600 hover:scale-110 transition-all z-[60] animate-in fade-in zoom-in"
              >
                <ChevronDown size={20} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white border-2 border-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            )}

            <div className="p-4 bg-white border-t border-slate-100 relative shadow-[0_-4px_15px_rgba(0,0,0,0.05)]">
              {/* FEATURE: TYPING UI */}
              {typingUsers.length > 0 && (
                <div className="absolute -top-6 left-6 text-[10px] text-slate-400 italic bg-white/80 px-2 py-0.5 rounded-full">
                   Someone is typing...
                </div>
              )}

              {/* Reply Mode Dialog - Inside Chat */}
              {showReplyDialog && replyingTo && (
                <div className="mb-3 bg-white rounded-2xl border-2 border-slate-200 shadow-lg p-4 animate-in slide-in-from-bottom-2">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-slate-800">Reply to Message</h3>
                    <button 
                      onClick={() => {
                        setShowReplyDialog(false);
                        setReplyingTo(null);
                      }}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <X size={18} />
                    </button>
                  </div>
                  
                  <div className="mb-3 p-3 bg-slate-50 rounded-xl border-l-4 border-slate-300">
                    <p className="text-xs font-medium text-slate-700">{replyingTo.senderName}</p>
                    <p className="text-xs text-slate-600 italic line-clamp-2">&quot;{replyingTo.text}&quot;</p>
                  </div>

                  <div className="space-y-2">
                    <button
                      onClick={() => {
                        if (!chatMessage.trim()) {
                          toast.error("Please type a message first");
                          return;
                        }
                        setShowReplyDialog(false);
                        sendChat();
                      }}
                      disabled={!chatMessage.trim()}
                      className="w-full p-3 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white rounded-xl font-medium transition-colors text-sm"
                    >
                      Reply Publicly
                    </button>
                    
                    <button
                      onClick={() => {
                        if (!chatMessage.trim()) {
                          toast.error("Please type a message first");
                          return;
                        }
                        setShowReplyDialog(false);
                        sendChat(true, replyingTo.senderId, replyingTo.senderName);
                      }}
                      disabled={!chatMessage.trim()}
                      className="w-full p-3 bg-purple-500 hover:bg-purple-600 disabled:bg-gray-300 disabled:cursor-not-allowed text-white rounded-xl font-medium transition-colors flex items-center justify-center gap-2 text-sm"
                    >
                      <Lock size={16} />
                      Reply Privately
                    </button>
                  </div>
                </div>
              )}

              {replyingTo && !showReplyDialog && (
                <div className="mb-3 p-2 bg-blue-50 rounded-xl flex items-center justify-between border-l-4 border-blue-500 animate-in slide-in-from-bottom-2">
                  <div className="flex items-center gap-2 overflow-hidden text-[11px]">
                    <CornerDownRight size={14} className="text-blue-500 shrink-0" />
                    <div className="truncate">
                      <span className="font-bold text-blue-600">Reply to {replyingTo.senderName}</span>
                      <p className="truncate text-slate-500 italic">&quot;{replyingTo.text}&quot;</p>
                    </div>
                  </div>
                  <button onClick={() => setReplyingTo(null)} className="text-slate-400 hover:text-red-500 p-1"><X size={16} /></button>
                </div>
              )}
              
              {status !== "APPROVED" && status !== "FINALIZED" ? (
                <div className="flex items-center gap-3">
                  <input type="file" ref={fileInputRef} className="hidden" accept="image/*" />
                  <Button size="icon" variant="ghost" disabled={isSending} onClick={() => fileInputRef.current?.click()} className="h-11 w-11 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-2xl transition-colors">
                    <ImagePlus size={20} />
                  </Button>
                  <input 
                    className="flex-1 bg-slate-100 rounded-2xl px-5 py-3.5 text-sm outline-none border-none focus:ring-2 focus:ring-blue-500/10 transition-all placeholder:text-slate-400" 
                    placeholder={isSending ? "Syncing..." : "Type your message..."} 
                    value={chatMessage} 
                    disabled={isSending}
                    onChange={(e) => setChatMessage(e.target.value)} 
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        if (replyingTo && chatMessage.trim()) {
                          setShowReplyDialog(true);
                        } else {
                          sendChat();
                        }
                      }
                    }}
                  />
                  <Button 
                    size="icon" 
                    onClick={() => {
                      if (replyingTo && chatMessage.trim()) {
                        setShowReplyDialog(true);
                      } else {
                        sendChat();
                      }
                    }} 
                    disabled={!chatMessage.trim() || isSending} 
                    className="bg-blue-600 hover:bg-blue-700 h-11 w-11 rounded-2xl shadow-lg transition-all active:scale-95"
                  >
                    {isSending ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
                  </Button>
                </div>
              ) : (
                <div className="py-2 text-center text-[11px] font-bold text-slate-400 uppercase tracking-widest">
                  Project Archive Read Only
                </div>
              )}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
